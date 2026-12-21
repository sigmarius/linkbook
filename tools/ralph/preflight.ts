import { runChecks } from "./checks.ts";

export const PREFLIGHT_RED = "окружение или ветка фазы уже красные";

/** Гоняет проверки конфига на чистой ветке фазы. Красное - агента не запускаем. */
export async function runPreflight(checks: string[], cwd: string, logPath: string): Promise<boolean> {
  return (await runChecks(checks, cwd, logPath)).ok;
}
