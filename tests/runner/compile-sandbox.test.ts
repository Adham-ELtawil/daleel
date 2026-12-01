import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Runner } from "@/src/runner/runner";

// Risk S1: the compile step must not be able to read files outside its work dir.
// Needs a real g++ and a working bwrap; skipped where user namespaces are unavailable.
const sandboxWorks =
  spawnSync("/usr/bin/bwrap", [
    ...["--ro-bind", "/usr", "/usr", "--ro-bind", "/lib", "/lib"],
    ...(existsSync("/lib64") ? ["--ro-bind", "/lib64", "/lib64"] : []),
    ...["--unshare-all", "/usr/bin/true"],
  ]).status === 0 && spawnSync("/usr/bin/g++", ["--version"]).status === 0;

describe.skipIf(!sandboxWorks)("compile step sandbox (risk S1)", () => {
  const marker = `DALEEL_SECRET_${randomBytes(12).toString("hex")}`;
  let secretDir = "";
  let secretFile = "";
  let runner: Runner;
  const binaries: string[] = [];

  beforeAll(async () => {
    secretDir = await mkdtemp(join(tmpdir(), "daleel-secret-"));
    secretFile = join(secretDir, "secret.txt");
    // A valid C++ token sequence, so an unsandboxed include compiles or echoes it in errors.
    await writeFile(secretFile, `int ${marker} = 1; ${marker} ${marker}\n`);
    const { createLocalRunner } = await import("@/src/runner/local");
    runner = createLocalRunner();
  });
  afterAll(async () => {
    for (const id of binaries) await runner.dispose(id);
    await rm(secretDir, { recursive: true, force: true });
  });

  async function expectNoLeak(source: string) {
    const compiled = await runner.compile(source, "cpp17");
    if (compiled.ok) {
      binaries.push(compiled.binaryId);
      const run = await runner.run(compiled.binaryId, "", {
        timeMs: 1000,
        memoryMb: 64,
        outputKb: 64,
      });
      expect(run.stdout + run.stderr).not.toContain(marker);
    } else {
      expect(compiled.output).not.toContain(marker);
    }
    expect(compiled.ok, "the compile must fail safely").toBe(false);
    return compiled;
  }

  it("rejects #include of an absolute path outside the work dir without echoing it", async () => {
    const compiled = await expectNoLeak(`#include "${secretFile}"\nint main(){}`);
    if (!compiled.ok) expect(compiled.output).toMatch(/No such file or directory/);
  }, 30000);

  it("rejects relative ../ traversal to a sibling temp dir", async () => {
    await expectNoLeak(`#include "../${basename(secretDir)}/secret.txt"\nint main(){}`);
    await expectNoLeak(`#include "../../../../../../..${secretFile}"\nint main(){}`);
  }, 30000);

  it("rejects assembler .incbin of a host file (would embed it in the binary)", async () => {
    await expectNoLeak(
      `#include <cstdio>\nextern "C" const char blob[];\nasm(".globl blob\\nblob: .incbin \\"${secretFile}\\"\\n.byte 0");\nint main(){std::fputs(blob, stdout);}`,
    );
  }, 30000);

  it("cannot read another process's environment through /proc", async () => {
    const child = spawn("sleep", ["30"], {
      env: { PATH: "/usr/bin:/bin", NODE_ENV: "test", LEAK: marker },
      stdio: "ignore",
    });
    try {
      await expectNoLeak(`#include "/proc/${child.pid}/environ"\nint main(){}`);
    } finally {
      child.kill("SIGKILL");
    }
  }, 30000);

  it("still compiles and runs standard programs with <bits/stdc++.h>", async () => {
    const compiled = await runner.compile(
      '#include <bits/stdc++.h>\nusing namespace std;\nint main(){vector<long long> v{3,1,2};sort(v.begin(),v.end());map<int,string> m{{1,"a"}};cout<<v[0]<<v[2]<<m[1]<<"\\n";}',
      "cpp17",
    );
    if (!compiled.ok) throw new Error(compiled.output);
    binaries.push(compiled.binaryId);
    expect(
      await runner.run(compiled.binaryId, "", { timeMs: 1000, memoryMb: 256, outputKb: 64 }),
    ).toMatchObject({ status: "ok", stdout: "13a\n" });
  }, 30000);

  it("reports normal compile errors", async () => {
    expect(await runner.compile("int main( {", "cpp17")).toMatchObject({
      ok: false,
      output: expect.stringContaining("error:"),
    });
  }, 30000);
});
