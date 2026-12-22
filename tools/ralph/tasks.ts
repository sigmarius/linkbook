import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { LoopCfg } from "./config.ts";
import { run } from "./exec.ts";

export type IssueLabel = { name: string };

export type Issue = {
  number: number;
  title: string;
  body: string;
  labels: IssueLabel[];
};

type RestIssue = {
  number: number;
  title: string;
  body: string | null;
  labels: Array<IssueLabel | string>;
  pull_request?: unknown;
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

function hasLabel(issue: Issue, name: string): boolean {
  return issue.labels.some((label) => label.name === name);
}

function skipIssue(issue: Issue): boolean {
  return hasLabel(issue, "blocked") || hasLabel(issue, "ralph-failed");
}

/** Выбирает открытую задачу фазы с закрытыми зависимостями и меньшим номером. */
export function pickNext(issues: Issue[], states: Record<number, string>): Issue | null {
  const eligible = issues.filter((issue) => {
    if (skipIssue(issue)) return false;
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

function restLabels(labels: RestIssue["labels"]): IssueLabel[] {
  return (labels || []).map((label) => (typeof label === "string" ? { name: label } : { name: label.name }));
}

function flattenIssuePages(data: unknown): RestIssue[] {
  if (!Array.isArray(data)) return [];
  if (data.length > 0 && Array.isArray(data[0])) return data.flat() as RestIssue[];
  return data as RestIssue[];
}

/** Список issues фазы через REST: `gh issue list` ходит в поиск и после close может вернуть уже закрытую задачу. */
async function listIssues(label: string, state: "open" | "closed", cwd: string): Promise<Issue[]> {
  const endpoint = `repos/{owner}/{repo}/issues?labels=${encodeURIComponent(label)}&state=${state}&per_page=100`;
  const data = await ghJson(["api", "--method", "GET", "--paginate", "--slurp", endpoint], cwd);
  return flattenIssuePages(data)
    .filter((item) => !item.pull_request)
    .map((item) => ({
      number: item.number,
      title: item.title,
      body: item.body || "",
      labels: restLabels(item.labels),
    }));
}

async function issueState(num: number, cwd: string): Promise<string> {
  const data = (await ghJson(["issue", "view", String(num), "--json", "state"], cwd)) as { state?: string };
  return (data.state || "").toUpperCase();
}

/** Выбирает следующую задачу: REST-список, затем сверка state, номера текущего прогона пропускает. */
export async function selectNextIssue(label: string, cwd: string, skip: Set<number> = new Set()): Promise<Issue | null> {
  const listed = (await listPhaseIssues(label, cwd)).filter((issue) => !skip.has(issue.number));
  const open: Issue[] = [];
  for (const issue of listed) {
    if ((await issueState(issue.number, cwd)) === "OPEN") open.push(issue);
  }
  return pickNext(open, await loadStates(open, cwd));
}

export async function listPhaseIssues(label: string, cwd: string): Promise<Issue[]> {
  return listIssues(label, "open", cwd);
}

type RestMilestone = { title?: string };

/** Milestone фичи должен уже создать скилл issues. Нет его - цикл не стартует. */
export async function ensureMilestone(title: string, cwd: string): Promise<void> {
  const data = await ghJson(["api", "--method", "GET", "--paginate", "--slurp", "repos/{owner}/{repo}/milestones?state=all"], cwd);
  const pages = Array.isArray(data) ? data : [];
  const items = pages.flatMap((page) => (Array.isArray(page) ? page : [page])) as RestMilestone[];
  if (!items.some((item) => item && item.title === title)) {
    throw new Error(`нет milestone ${title}`);
  }
}

/** Живой журнал текущей фазы. Архивный docs/ralph/progress.md не трогает. */
export function ensureProgressFile(cwd: string, cfg: Pick<LoopCfg, "feature" | "phase" | "progressPath">): void {
  const path = join(cwd, cfg.progressPath);
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) return;
  writeFileSync(path, `# Ralph progress\n\nЖурнал фазы ${cfg.phase} фичи \`${cfg.feature}\`.\n\nАгент дописывает сюда после каждой задачи: что сделал, что узнал, что важно следующей итерации.\n`);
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

const CRITERIA_HEAD = /Закрытые критерии(?: готовности)?\s*:\s*/i;
// `\b` в JS не считает кириллицу словом, поэтому граница - пробел или конец строки.
const REVIEW_NOTE = /^замечания ревью(?:\s|$)/i;

function readyCriteria(issueBody: string): string[] {
  const match = READY_HEAD.exec(issueBody);
  if (!match) return [];
  const start = match.index + match[0].length;
  const rest = issueBody.slice(start);
  const next = rest.search(/^##\s+/m);
  const section = next >= 0 ? rest.slice(0, next) : rest;
  return [...section.matchAll(/^\s*[-*]\s+\[[ xX]\]\s+(.*)$/gm)].map((item) => item[1].trim()).filter(Boolean);
}

function criterionItems(rest: string, issueBody = ""): { items: string[]; notes: string[] } {
  const notes: string[] = [];
  const lines = rest
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*]\s*/, "").trim())
    .filter(Boolean)
    .filter((line) => {
      if (!REVIEW_NOTE.test(line)) return true;
      notes.push(line);
      return false;
    });
  const source = lines.join(" ");
  const known = readyCriteria(issueBody).filter((label) => source.includes(label));
  if (known.length > 0) return { items: known, notes };
  const parts = source.includes(";") ? source.split(/\s*;\s*/) : lines;
  return {
    items: parts.map((item) => item.replace(/^[.\s]+|[.\s]+$/g, "")).filter(Boolean),
    notes,
  };
}

/** Собирает markdown-комментарий issue: абзац отчета и список критериев. */
export function formatIssueComment(body: string, issueBody = ""): string {
  const trimmed = body.trim();
  const match = CRITERIA_HEAD.exec(trimmed);
  if (!match) return `## Ralph\n\n${trimmed}\n`;
  const intro = trimmed.slice(0, match.index).trim();
  const { items, notes } = criterionItems(trimmed.slice(match.index + match[0].length), issueBody);
  const blocks = [
    "## Ralph",
    "",
    "> [!NOTE]",
    "> Задача закрыта, критерии ниже.",
  ];
  if (intro) blocks.push("", intro);
  if (items.length > 0) {
    blocks.push("", "### Закрытые критерии", "", ...items.map((item) => `- ${item}`));
  }
  if (notes.length > 0) blocks.push("", ...notes);
  return `${blocks.join("\n")}\n`;
}

export { ensurePhasePr, formatPhasePrBody } from "./tasks-pr.ts";

function writeMarkdown(name: string, body: string): string {
  const path = join(tmpdir(), name);
  writeFileSync(path, body);
  return path;
}

export async function commentIssue(num: number, body: string, cwd: string): Promise<void> {
  const data = (await ghJson(["issue", "view", String(num), "--json", "body"], cwd)) as { body?: string };
  const path = writeMarkdown(`ralph-comment-${num}.md`, formatIssueComment(body, data.body || ""));
  await ghOk(["issue", "comment", String(num), "--body-file", path], cwd);
}

/** Комментарий без обертки ## Ralph: ревью и прочий уже готовый markdown. */
export async function commentIssueRaw(num: number, body: string, cwd: string): Promise<void> {
  const path = writeMarkdown(`ralph-comment-${num}.md`, body.endsWith("\n") ? body : `${body}\n`);
  await ghOk(["issue", "comment", String(num), "--body-file", path], cwd);
}

export async function closeIssue(num: number, body: string, cwd: string): Promise<void> {
  // gh issue close принимает только --comment без файла, поэтому markdown уходит отдельным комментарием.
  await commentIssue(num, body, cwd);
  await ghOk(["issue", "close", String(num)], cwd);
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

export async function markFailed(num: number, body: string, cwd: string): Promise<void> {
  await run("gh", ["label", "create", "ralph-failed", "--color", "D93F0B", "--description", "Ralph failed"], { cwd });
  await ghOk(["issue", "edit", String(num), "--add-label", "ralph-failed"], cwd);
  await commentIssue(num, body, cwd);
}
