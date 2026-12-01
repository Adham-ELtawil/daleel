import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Needs root and a SECRET_CANARY in this process's env, e.g.
// sudo env RUNNER_SETPRIV_INTEGRATION=1 SECRET_CANARY=canary-$RANDOM npx vitest run tests/runner/setpriv.integration.test.ts
describe.skipIf(!process.env.RUNNER_SETPRIV_INTEGRATION)("setpriv runner (no bwrap)", () => {
  const limits = { timeMs: 2000, memoryMb: 256, outputKb: 64 };
  const canary = process.env.SECRET_CANARY ?? "";

  it("still judges the Watermelon example", async () => {
    const { createLocalRunner } = await import("@/src/runner/local");
    const runner = createLocalRunner("setpriv");
    const compiled = await runner.compile(
      await readFile("docs/examples/cf-4A-watermelon/student.cpp", "utf8"),
      "cpp17",
    );
    if (!compiled.ok) throw new Error(compiled.output);
    const result = await runner.run(compiled.binaryId, "2\n", limits);
    expect(result.status).toBe("ok");
    expect(result.stdout.trim()).toBe("YES");
    await runner.dispose(compiled.binaryId);
  });

  it("cannot read the key (environ, key file, #include) or touch the DB", async () => {
    expect(process.getuid?.()).toBe(0);
    expect(canary.length).toBeGreaterThan(8);
    const secrets = await mkdtemp(join(tmpdir(), "daleel-secrets-"));
    await chmod(secrets, 0o700);
    const key = join(secrets, "key"),
      db = join(secrets, "daleel.db");
    await writeFile(key, canary, { mode: 0o600 });
    await writeFile(db, "db", { mode: 0o600 });
    const { createLocalRunner } = await import("@/src/runner/local");
    const runner = createLocalRunner("setpriv");
    try {
      const compiled = await runner.compile(
        await readFile("tests/fixtures/runner/attack.cpp", "utf8"),
        "cpp17",
      );
      if (!compiled.ok) throw new Error(compiled.output);
      const result = await runner.run(compiled.binaryId, `${canary} ${key} ${db}\n`, limits);
      console.log(result.stdout);
      expect(result.stdout).toContain("environ_leak=safe");
      expect(result.stdout).toContain("key_file=safe");
      expect(result.stdout).toContain("db_read=safe");
      expect(result.stdout).toContain("db_write=safe");
      expect(result.stdout).toContain("kill_pid1=safe");
      expect(result.stdout).toContain("kill_parent=safe");
      expect(await readFile(db, "utf8")).toBe("db");
      await runner.dispose(compiled.binaryId);

      const included = await runner.compile(`#include "${key}"\nint main(){}`, "cpp17");
      expect(included.ok).toBe(false);
      if (!included.ok) {
        console.log(included.output);
        expect(included.output).not.toContain(canary);
      }
      const environ = await runner.compile(
        `#include "/proc/${process.pid}/environ"\nint main(){}`,
        "cpp17",
      );
      expect(environ.ok).toBe(false);
      if (!environ.ok) expect(environ.output).not.toContain(canary);
    } finally {
      await rm(secrets, { recursive: true, force: true });
    }
  });
});
