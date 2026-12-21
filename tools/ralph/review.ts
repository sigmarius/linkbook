import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { inspectAgentEvents } from "./agent.ts";
import { appendRunLog, run } from "./exec.ts";
import { parseReviewReport, type ReviewReport } from "./review-parse.ts";
import { addUsage, emptyUsage, parseGrokUsage, type TokenUsage } from "./summary.ts";

export { parseReviewConfig, parseReviewReport, reviewLogLine, verdict } from "./review-parse.ts";
export type { ReviewCfg, ReviewFinding, ReviewReport, ReviewVerdict } from "./review-parse.ts";
export { renderReviewComment } from "./review-comment.ts";

function grokBin(): string {
  return process.env.RALPH_BIN_GROK || "grok";
}

/** На Windows любой профиль кроме off снимает always-approve; read-only держит allowlist tools. */
export function reviewSandboxProfile(): string {
  return process.platform === "win32" ? "off" : "read-only";
}

export type ReviewArgsOpts = { promptPath: string; cwd: string };

/** Собирает argv ревьюера: новая сессия, только чтение, без add-dir и без resume. */
export function reviewArgs(opts: ReviewArgsOpts): string[] {
  return [
    "--prompt-file", opts.promptPath,
    "--sandbox", reviewSandboxProfile(),
    "--always-approve",
    "--cwd", opts.cwd,
    "--output-format", "streaming-json",
    "--disable-web-search",
    "--no-auto-update",
    "--no-subagents",
    "--tools", "read_file,grep,list_dir",
    "--disallowed-tools", "Agent",
    "--deny", "Bash(*)",
    "--deny", "Edit(*)",
    "--deny", "Write(*)",
  ];
}

export function reviewCommandLine(opts: ReviewArgsOpts): string {
  return [grokBin(), ...reviewArgs(opts)].join(" ");
}

export type ReviewRun =
  | { ok: true; report: ReviewReport; usage: TokenUsage }
  | { ok: false; error: string; usage: TokenUsage };

type ReviewLaunch = { cwd: string; promptPath: string; eventsPath: string; reportPath: string };

function reviewUsage(eventsPath: string, raw: string): TokenUsage {
  return parseGrokUsage(existsSync(eventsPath) ? readFileSync(eventsPath, "utf8") : raw);
}

async function launchReviewer(opts: ReviewLaunch): Promise<ReviewRun> {
  mkdirSync(dirname(opts.eventsPath), { recursive: true });
  writeFileSync(opts.eventsPath, "");
  appendRunLog(`grok review sandbox=${reviewSandboxProfile()} prompt=${opts.promptPath}`);
  const output = await run(grokBin(), reviewArgs(opts), { cwd: opts.cwd, streamPath: opts.eventsPath });
  const raw = output.stdout || output.stderr;
  if (!output.stdout && output.stderr) writeFileSync(opts.eventsPath, output.stderr);
  const inspected = inspectAgentEvents(raw);
  writeFileSync(opts.reportPath, inspected.text);
  const usage = reviewUsage(opts.eventsPath, raw);
  if (output.code !== 0) return { ok: false, error: `grok review завершился с кодом ${output.code}`, usage };
  if (inspected.stopReason && inspected.stopReason !== "end_turn") {
    return { ok: false, error: `stopReason=${inspected.stopReason}`, usage };
  }
  if (inspected.error) return { ok: false, error: inspected.error, usage };
  try {
    return { ok: true, report: parseReviewReport(inspected.text), usage };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error), usage };
  }
}

async function cachedDiff(cwd: string): Promise<string> {
  const result = await run("git", ["diff", "--cached", "--no-color"], { cwd, log: false });
  if (result.code !== 0) throw new Error(result.stderr || "git diff --cached failed");
  return result.stdout;
}

/** Индексирует дерево и сохраняет staged diff для ревьюера. */
export async function stageReviewDiff(cwd: string, diffPath: string): Promise<string> {
  const added = await run("git", ["add", "-A"], { cwd });
  if (added.code !== 0) throw new Error(added.stderr || "git add -A failed");
  const diff = await cachedDiff(cwd);
  mkdirSync(dirname(diffPath), { recursive: true });
  writeFileSync(diffPath, diff);
  return diff;
}

function sameDiff(saved: string, current: string): boolean {
  return saved.replace(/\r\n/g, "\n") === current.replace(/\r\n/g, "\n");
}

/** Один повтор при падении или невалидном JSON. Смена индекса после ревью тоже неудача. */
export async function runReviewRound(opts: ReviewLaunch & { diffPath: string; savedDiff: string }): Promise<ReviewRun> {
  let last: ReviewRun = { ok: false, error: "ревьюер не запускался", usage: emptyUsage() };
  let usage = emptyUsage();
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    last = await launchReviewer(opts);
    usage = addUsage(usage, last.usage);
    if (last.ok) {
      const current = await cachedDiff(opts.cwd);
      if (!sameDiff(opts.savedDiff, current) || !sameDiff(opts.savedDiff, readFileSync(opts.diffPath, "utf8"))) {
        last = { ok: false, error: "ревьюер изменил индекс", usage: last.usage };
      }
    }
    if (last.ok) return { ...last, usage };
    appendRunLog(`review attempt ${attempt} failed: ${last.error.replace(/\s+/g, " ")}`);
  }
  return { ...last, usage };
}
