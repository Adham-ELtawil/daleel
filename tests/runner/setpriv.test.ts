import { expect, it, vi } from "vitest";

vi.mock("node:fs", async (original) => ({
  ...(await original<typeof import("node:fs")>()),
  accessSync: vi.fn(),
}));

const drop = (uid: number) => [
  "setpriv",
  `--reuid=${uid}`,
  `--regid=${uid}`,
  "--clear-groups",
  "--no-new-privs",
  "--inh-caps=-all",
  "--",
];

it("compiles as the per-binary unprivileged uid in setpriv mode", async () => {
  const { compileCommand } = await import("@/src/runner/local");
  const invocation = compileCommand("/tmp/d", { uid: 60123, netns: false });
  expect(invocation.command).toBe("timeout");
  expect(invocation.args).toEqual([
    "20s",
    "prlimit",
    "--as=1073741824",
    "--cpu=20",
    "--nproc=64",
    "--",
    ...drop(60123),
    "g++",
    "-std=c++17",
    "-O2",
    "-pipe",
    "-DONLINE_JUDGE",
    "-o",
    "/tmp/d/a.out",
    "/tmp/d/main.cpp",
  ]);
});

it.each([false, true])(
  "runs the binary as the unprivileged uid without bwrap (netns=%s)",
  async (netns) => {
    const { runCommand } = await import("@/src/runner/local");
    const invocation = runCommand(
      "/tmp/d",
      { timeMs: 1500, memoryMb: 256, outputKb: 64 },
      true,
      64,
      { uid: 60123, netns },
    );
    expect(invocation.command).toBe("prlimit");
    expect(invocation.args).toEqual([
      "--as=268435456",
      "--cpu=3",
      "--fsize=65536",
      "--nproc=64",
      "--",
      ...(netns ? ["unshare", "--net", "--"] : []),
      ...drop(60123),
      "/tmp/d/a.out",
    ]);
    expect(invocation.args).not.toContain("bwrap");
    expect(invocation.args).not.toContain("-c");
  },
);

it("rejects uid 0 and out-of-range sandbox uids", async () => {
  const { runCommand } = await import("@/src/runner/local");
  for (const uid of [0, 999, 70000])
    expect(() =>
      runCommand("/tmp/d", { timeMs: 1000, memoryMb: 64, outputKb: 1 }, true, 64, {
        uid,
        netns: false,
      }),
    ).toThrow();
});

it("setpriv mode needs setpriv and root but not bwrap", async () => {
  const { accessSync } = await import("node:fs");
  vi.mocked(accessSync).mockImplementation((path) => {
    if (String(path).endsWith("bwrap")) throw new Error("ENOENT");
  });
  const { localAvailable } = await import("@/src/runner/local");
  expect(localAvailable("bwrap")).toBe(false);
  expect(localAvailable("setpriv", 0)).toBe(true);
  expect(localAvailable("setpriv", 1000)).toBe(false);
  vi.mocked(accessSync).mockReset();
});

it("factory selects the sandbox from RUNNER_SANDBOX and rejects unknown values", async () => {
  const { RunnerEnvSchema } = await import("@/src/env");
  expect(RunnerEnvSchema.parse({}).RUNNER_SANDBOX).toBe("bwrap");
  expect(RunnerEnvSchema.parse({ RUNNER_SANDBOX: "setpriv" }).RUNNER_SANDBOX).toBe("setpriv");
  expect(() => RunnerEnvSchema.parse({ RUNNER_SANDBOX: "none" })).toThrow();
});
