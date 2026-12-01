import { RunnerEnvSchema } from "@/src/env";
import { createLocalRunner } from "./local";
import { createNoneRunner } from "./none";
import type { Runner } from "./runner";

export function createRunner(env: Record<string, string | undefined>): Runner {
  const { RUNNER_PROVIDER, RUNNER_SANDBOX } = RunnerEnvSchema.parse(env);
  return RUNNER_PROVIDER === "local" ? createLocalRunner(RUNNER_SANDBOX) : createNoneRunner();
}
export function runnerHealth(env: Record<string, string | undefined>): "ok" | "off" | "down" {
  try {
    return createRunner(env).name === "none" ? "off" : "ok";
  } catch {
    return "down";
  }
}
