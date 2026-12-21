import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./exec.ts";
import { isDirty, switchPhase } from "./git.ts";

async function gitOk(args: string[], cwd: string): Promise<string> {
  const result = await run("git", args, { cwd });
  if (result.code !== 0) throw new Error(result.stderr || result.stdout || `git ${args.join(" ")}`);
  return result.stdout;
}

async function parkChanges(message: string, phaseBranch: string, cwd: string): Promise<string | null> {
  let sha: string | null = null;
  if (await isDirty(cwd)) {
    await gitOk(["stash", "push", "--include-untracked", "-m", message], cwd);
    sha = (await gitOk(["rev-parse", "--verify", "stash@{0}"], cwd)).trim();
  }
  await switchPhase(phaseBranch, cwd, true);
  return sha;
}

/** Прячет незакоммиченную работу blocked и возвращает на ветку фазы. */
export async function parkBlockedChanges(issue: number, phaseBranch: string, cwd: string): Promise<string | null> {
  return parkChanges(`ralph blocked #${issue}`, phaseBranch, cwd);
}

/** Прячет незакоммиченную работу неудачной задачи и возвращает на ветку фазы. */
export async function parkFailedChanges(issue: number, phaseBranch: string, cwd: string): Promise<string | null> {
  return parkChanges(`ralph failed #${issue}`, phaseBranch, cwd);
}

/** SHA-256 от git diff HEAD и содержимого неотслеживаемых файлов. */
export async function diffHash(cwd: string): Promise<string> {
  const diff = await gitOk(["diff", "HEAD", "--no-color"], cwd);
  const listed = await gitOk(["ls-files", "--others", "--exclude-standard"], cwd);
  const hash = createHash("sha256");
  hash.update(diff);
  for (const file of listed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).sort()) {
    hash.update(`\0${file}\0`);
    hash.update(readFileSync(join(cwd, file)));
  }
  return hash.digest("hex");
}

/** Первый возврат только запоминает хеш. Совпадение со прошлым - агент ничего не изменил. */
export function sameProgress(previous: string | null, current: string): boolean {
  return previous !== null && previous === current;
}
