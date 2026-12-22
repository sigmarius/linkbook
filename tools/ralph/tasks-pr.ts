import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./exec.ts";

async function ghOk(args: string[], cwd: string): Promise<string> {
  const result = await run("gh", args, { cwd });
  if (result.code !== 0) throw new Error(result.stderr || result.stdout || "gh failed");
  return result.stdout;
}

function writeMarkdown(name: string, body: string): string {
  const path = join(tmpdir(), name);
  writeFileSync(path, body);
  return path;
}

/** Собирает markdown-тело PR фазы со списком закрытых задач. */
export function formatPhasePrBody(closed: string[], branch: string): string {
  const unique = [...new Set(closed.map((line) => line.trim()).filter(Boolean))];
  const list = unique.length > 0 ? unique.map((line) => `- ${line}`).join("\n") : "- нет";
  return `## Закрытые задачи\n\n${list}\n\nВетка фазы: \`${branch}\`\n`;
}

/** Создает PR фазы с телом summary или комментирует уже открытый. Milestone обязателен. */
export async function ensurePhasePr(branch: string, body: string, cwd: string, milestone: string): Promise<void> {
  const listed = await ghOk(["pr", "list", "--head", branch, "--base", "main", "--json", "number"], cwd);
  const prs = JSON.parse(listed || "[]") as { number?: number }[];
  const path = writeMarkdown(`ralph-pr-${branch}.md`, body);
  if (prs.length > 0) {
    const num = prs[0]?.number;
    if (!num) throw new Error("у PR фазы нет номера");
    await ghOk(["pr", "edit", String(num), "--milestone", milestone], cwd);
    await ghOk(["pr", "comment", String(num), "--body-file", path], cwd);
    return;
  }
  await ghOk([
    "pr", "create", "--base", "main", "--head", branch, "--milestone", milestone,
    "--title", `feat: закрывает задачи ${branch}`, "--body-file", path,
  ], cwd);
}
