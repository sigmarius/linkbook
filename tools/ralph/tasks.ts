import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./exec.ts";

export type IssueLabel = { name: string };

export type Issue = {
  number: number;
  title: string;
  body: string;
  labels: IssueLabel[];
};

export type DepParse =
  | { ok: true; deps: number[] }
  | { ok: false; reason: string };

const DEP_HEAD = /^##\s+Зависимости\s*$/im;
const READY_HEAD = /^##\s+Критерии готовности\s*$/im;

/** Достает номера зависимостей только из раздела "Зависимости". */
export function parseDependencies(body: string): DepParse {
  const match = DEP_HEAD.exec(body);
  if (!match) return { ok: false, reason: "нет раздела Зависимости" };
  const rest = body.slice(match.index + match[0].length);
  const next = rest.search(/^##\s+/m);
  const section = (next >= 0 ? rest.slice(0, next) : rest).trim();
  if (!section) return { ok: false, reason: "пустой раздел Зависимости" };
  if (/^нет\.?$/i.test(section)) return { ok: true, deps: [] };
  const deps = [...section.matchAll(/#(\d+)/g)].map((item) => Number(item[1]));
  const unique = [...new Set(deps)];
  if (unique.length === 0) return { ok: false, reason: "в Зависимостях нет номеров и нет слова нет" };
  return { ok: true, deps: unique };
}

/** Ставит [x] только у критериев, чей текст есть в summary агента. */
export function tickReadyCriteria(body: string, summary: string): string {
  const match = READY_HEAD.exec(body);
  if (!match) return body;
  const start = match.index + match[0].length;
  const rest = body.slice(start);
  const next = rest.search(/^##\s+/m);
  const section = next >= 0 ? rest.slice(0, next) : rest;
  const ticked = section.replace(/^(\s*[-*]\s+)\[ \](.*)$/gm, (line, prefix: string, text: string) => {
    const label = text.trim();
    return label && summary.includes(label) ? `${prefix}[x]${text}` : line;
  });
  return body.slice(0, start) + ticked + (next >= 0 ? rest.slice(next) : "");
}

function hasBlocked(issue: Issue): boolean {
  return issue.labels.some((label) => label.name === "blocked");
}

/** Выбирает открытую задачу фазы с закрытыми зависимостями и меньшим номером. */
export function pickNext(issues: Issue[], states: Record<number, string>): Issue | null {
  const eligible = issues.filter((issue) => {
    if (hasBlocked(issue)) return false;
    const parsed = parseDependencies(issue.body || "");
    if (!parsed.ok) return false;
    return parsed.deps.every((num) => states[num] === "CLOSED");
  });
  eligible.sort((a, b) => a.number - b.number);
  return eligible[0] ?? null;
}

async function ghJson(args: string[], cwd: string): Promise<unknown> {
  const result = await run("gh", args, { cwd });
  if (result.code !== 0) throw new Error(result.stderr || result.stdout || "gh failed");
  return JSON.parse(result.stdout || "null");
}

async function listIssues(label: string, state: "open" | "closed", cwd: string): Promise<Issue[]> {
  const limit = 1000;
  const data = await ghJson(
    ["issue", "list", "--label", label, "--state", state, "--json", "number,title,body,labels", "--limit", String(limit)],
    cwd,
  );
  if (Array.isArray(data) && data.length === limit) throw new Error("список issues обрезан лимитом gh");
  return Array.isArray(data) ? (data as Issue[]) : [];
}

export async function listPhaseIssues(label: string, cwd: string): Promise<Issue[]> {
  return listIssues(label, "open", cwd);
}

export async function closedPhaseLines(label: string, cwd: string): Promise<string[]> {
  return (await listIssues(label, "closed", cwd)).map((issue) => `#${issue.number} ${issue.title}`);
}

export async function dependencyStates(nums: number[], cwd: string): Promise<Record<number, string>> {
  const states: Record<number, string> = {};
  for (const num of nums) {
    const data = (await ghJson(["issue", "view", String(num), "--json", "state"], cwd)) as { state?: string };
    states[num] = data.state || "";
  }
  return states;
}

export async function loadStates(issues: Issue[], cwd: string): Promise<Record<number, string>> {
  const nums = new Set<number>();
  for (const issue of issues) {
    const parsed = parseDependencies(issue.body || "");
    if (parsed.ok) parsed.deps.forEach((num) => nums.add(num));
  }
  return dependencyStates([...nums], cwd);
}

async function ghOk(args: string[], cwd: string): Promise<string> {
  const result = await run("gh", args, { cwd });
  if (result.code !== 0) throw new Error(result.stderr || result.stdout || "gh failed");
  return result.stdout;
}

function oneLine(body: string): string {
  return body.replace(/\s+/g, " ").trim();
}

export async function commentIssue(num: number, body: string, cwd: string): Promise<void> {
  await ghOk(["issue", "comment", String(num), "--body", oneLine(body)], cwd);
}

export async function closeIssue(num: number, body: string, cwd: string): Promise<void> {
  await ghOk(["issue", "close", String(num), "--comment", oneLine(body)], cwd);
}

export async function markCriteriaDone(num: number, cwd: string, summary: string): Promise<void> {
  const data = (await ghJson(["issue", "view", String(num), "--json", "body"], cwd)) as { body?: string };
  const next = tickReadyCriteria(data.body || "", summary);
  if (next === (data.body || "")) return;
  const path = join(tmpdir(), `ralph-issue-${num}.md`);
  writeFileSync(path, next);
  await ghOk(["issue", "edit", String(num), "--body-file", path], cwd);
}

export async function markBlocked(num: number, body: string, cwd: string): Promise<void> {
  await run("gh", ["label", "create", "blocked", "--color", "B60205", "--description", "Ralph blocked"], { cwd });
  await ghOk(["issue", "edit", String(num), "--add-label", "blocked"], cwd);
  await commentIssue(num, body, cwd);
}

export async function ensurePhasePr(branch: string, closed: string[], cwd: string): Promise<void> {
  const listed = await ghOk(["pr", "list", "--head", branch, "--base", "main", "--json", "number"], cwd);
  const prs = JSON.parse(listed || "[]") as unknown[];
  if (prs.length > 0) return;
  const list = closed.length > 0 ? closed.join("; ") : "нет";
  const body = `Закрытые задачи: ${list}. Ветка фазы: ${branch}`;
  await ghOk(["pr", "create", "--base", "main", "--head", branch, "--title", `feat: закрывает задачи ${branch}`, "--body", body], cwd);
}
