import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./exec.ts";
import { isDirty } from "./git.ts";

const POSTMAN_SPEC = "79a88d26-d1ce-4920-953f-ffbef8f604ab";
const POSTMAN_COLLECTION = "60905167-da19560d-60ae-43e4-9cf9-c2aa1b9d6da1";
const POSTMAN_LOGIN = "60905167-9ba01880-a3e5-4a53-8339-e4ac8cefed96";
const POSTMAN_WORKSPACE = "8d856386-7322-4b25-865c-3df92b344025";

export type CheckResult = { ok: boolean; log: string };

/** Проверяет, что агент оставил изменения в рабочей копии. */
export async function workingTreeDirty(cwd: string): Promise<boolean> {
  return isDirty(cwd);
}

/** Гоняет команды конфига снаружи песочницы и пишет полный вывод в check.log. */
export async function runChecks(commands: string[], cwd: string, logPath: string): Promise<CheckResult> {
  writeFileSync(logPath, "");
  let ok = true;
  for (const command of commands) {
    const result = await run(command, [], { cwd, shell: true, log: true, logPath });
    const block = `$ ${command}\nexit=${result.code}\n${result.stdout}${result.stderr}\n`;
    appendFileSync(logPath, block);
    if (result.code !== 0) ok = false;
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

function note(logPath: string, line: string): void {
  appendFileSync(logPath, `${line}\n`);
}

/** После зеленой API-задачи пытается синхронизировать Postman. Ошибка не валит цикл. */
export async function syncPostmanIfNeeded(files: string[], cwd: string, logPath: string): Promise<void> {
  if (!apiTouched(files)) return;
  const who = await run("postman", ["whoami"], { cwd, log: true, logPath });
  if (who.code !== 0) {
    note(logPath, "Postman CLI недоступен, Spec/Collection не обновлены");
    return;
  }
  const specPath = join(cwd, "docs", "api", "swagger.yaml");
  if (!existsSync(specPath)) {
    note(logPath, "нет docs/api/swagger.yaml, Spec/Collection не обновлены");
    return;
  }
  const uploaded = await run("postman", ["spec", "file", "update", POSTMAN_SPEC, "index.yaml"], {
    cwd, stdin: readFileSync(specPath, "utf8"), log: true, logPath,
  });
  if (uploaded.code !== 0) {
    note(logPath, "не удалось залить swagger.yaml в Spec Hub, Collection не обновлена");
    return;
  }
  const synced = await run("postman", ["spec", "sync", "collection", POSTMAN_SPEC, "--collection-id", POSTMAN_COLLECTION], {
    cwd, log: true, logPath,
  });
  if (synced.code !== 0) {
    const generated = await run("postman", [
      "spec", "generate", "collection", POSTMAN_SPEC, "-n", "Linkbook API", "-w", POSTMAN_WORKSPACE, "--folder-strategy", "Tags",
    ], { cwd, log: true, logPath });
    if (generated.code !== 0) {
      note(logPath, "sync и generate коллекции не прошли, Spec/Collection не обновлены");
      return;
    }
    note(logPath, "sync не прошел, коллекция сгенерирована заново; дубликат Linkbook API не удалять без подтверждения");
  }
  const login = await run("postman", [
    "collection", "request", "update", POSTMAN_LOGIN, "--collection", POSTMAN_COLLECTION,
    "-w", POSTMAN_WORKSPACE, "--scripts", "test:@docs/postman/save-login-token.js",
  ], { cwd, log: true, logPath });
  note(logPath, login.code === 0 ? "Postman Spec/Collection обновлены" : "коллекция обновлена, скрипт Login user не накатился");
}
