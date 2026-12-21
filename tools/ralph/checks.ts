import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appendRunLog, run } from "./exec.ts";
import { isDirty } from "./git.ts";

const MAKE_FALLBACK: Record<string, string[]> = {
  "make check": [
    "cd web && npm run lint",
    "cd web && npm run format:check",
    "cd web && npm run typecheck",
    "bash scripts/check-gofmt.sh api",
    "bash scripts/check-gofmt.sh worker",
    "docker compose run --rm --no-deps -T api go vet ./...",
    "docker compose run --rm --no-deps -T worker go vet ./...",
  ],
  "make test": [
    "node --test tools/ralph/tasks.test.ts tools/ralph/report.test.ts tools/ralph/ralph.test.ts",
    "cd web && npm test",
    "docker compose run --rm -T api go test ./...",
    "docker compose run --rm --no-deps -T worker go test ./...",
  ],
};

const POSTMAN_SPEC = "79a88d26-d1ce-4920-953f-ffbef8f604ab";
const POSTMAN_COLLECTION = "60905167-da19560d-60ae-43e4-9cf9-c2aa1b9d6da1";
const POSTMAN_LOGIN = "60905167-9ba01880-a3e5-4a53-8339-e4ac8cefed96";
const POSTMAN_WORKSPACE = "8d856386-7322-4b25-865c-3df92b344025";

export type CheckResult = { ok: boolean; log: string };

/** Проверяет, что агент оставил изменения в рабочей копии. */
export async function workingTreeDirty(cwd: string): Promise<boolean> {
  return isDirty(cwd);
}

async function makeMissing(command: string, cwd: string): Promise<boolean> {
  if (!command.startsWith("make ")) return false;
  try {
    const probe = process.platform === "win32"
      ? await run("where", ["make"], { cwd, log: false })
      : await run("sh", ["-c", "command -v make"], { cwd, log: false });
    return probe.code !== 0;
  } catch {
    return true;
  }
}

async function runCheckStep(command: string, cwd: string, logPath: string): Promise<boolean> {
  const result = await run(command, [], { cwd, shell: true, log: true, logPath });
  appendFileSync(logPath, `$ ${command}\nexit=${result.code}\n${result.stdout}${result.stderr}\n`);
  return result.code === 0;
}

/** Гоняет команды конфига снаружи песочницы и пишет полный вывод в check.log. */
export async function runChecks(commands: string[], cwd: string, logPath: string): Promise<CheckResult> {
  writeFileSync(logPath, "");
  let ok = true;
  for (const command of commands) {
    const fallback = (await makeMissing(command, cwd)) ? MAKE_FALLBACK[command] : undefined;
    const steps = fallback || [command];
    if (fallback) appendFileSync(logPath, `make нет в PATH, выполняю шаги вместо ${command}\n`);
    for (const step of steps) {
      if (!(await runCheckStep(step, cwd, logPath))) ok = false;
    }
  }
  return { ok, log: readFileSync(logPath, "utf8") };
}

/** Последние n строк check.log для повторного промпта. */
export function tailLog(logPath: string, lines = 80): string {
  if (!existsSync(logPath)) return "";
  return readFileSync(logPath, "utf8").trimEnd().split(/\r?\n/).slice(-lines).join("\n");
}

function apiTouched(files: string[]): boolean {
  return files.some((file) => file.startsWith("backend/api/") || file.startsWith("docs/api/"));
}

/** После зеленой API-задачи пытается синхронизировать Postman. Ошибка не валит цикл. */
export async function syncPostmanIfNeeded(files: string[], cwd: string): Promise<void> {
  if (!apiTouched(files)) return;
  const who = await run("postman", ["whoami"], { cwd, log: true });
  if (who.code !== 0) {
    appendRunLog("Postman CLI недоступен, Spec/Collection не обновлены");
    return;
  }
  const specPath = join(cwd, "docs", "api", "swagger.yaml");
  if (!existsSync(specPath)) {
    appendRunLog("нет docs/api/swagger.yaml, Spec/Collection не обновлены");
    return;
  }
  const uploaded = await run("postman", ["spec", "file", "update", POSTMAN_SPEC, "index.yaml"], {
    cwd, stdin: readFileSync(specPath, "utf8"), log: true,
  });
  if (uploaded.code !== 0) {
    appendRunLog("не удалось залить swagger.yaml в Spec Hub, Collection не обновлена");
    return;
  }
  const synced = await run("postman", ["spec", "sync", "collection", POSTMAN_SPEC, "--collection-id", POSTMAN_COLLECTION], {
    cwd, log: true,
  });
  if (synced.code !== 0) {
    const generated = await run("postman", [
      "spec", "generate", "collection", POSTMAN_SPEC, "-n", "Linkbook API", "-w", POSTMAN_WORKSPACE, "--folder-strategy", "Tags",
    ], { cwd, log: true });
    if (generated.code !== 0) {
      appendRunLog("sync и generate коллекции не прошли, Spec/Collection не обновлены");
      return;
    }
    appendRunLog("sync не прошел, коллекция сгенерирована заново; дубликат Linkbook API не удалять без подтверждения");
  }
  const login = await run("postman", [
    "collection", "request", "update", POSTMAN_LOGIN, "--collection", POSTMAN_COLLECTION,
    "-w", POSTMAN_WORKSPACE, "--scripts", "test:@docs/postman/save-login-token.js",
  ], { cwd, log: true });
  appendRunLog(login.code === 0 ? "Postman Spec/Collection обновлены" : "коллекция обновлена, скрипт Login user не накатился");
}
