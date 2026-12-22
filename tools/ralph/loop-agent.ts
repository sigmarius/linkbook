import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resumeAgent, runAgent } from "./agent.ts";
import { appendRunLog } from "./exec.ts";
import { failedReport, parseReport, type AgentReport } from "./report.ts";
import { renderCheckFix, renderReviewFix } from "./review-prompt.ts";
import { addUsage, emptyUsage, type TokenUsage } from "./summary.ts";
import type { Issue } from "./tasks.ts";

const here = dirname(fileURLToPath(import.meta.url));

export type AgentAsk = {
  report: AgentReport;
  sessionId: string | null;
  resumeFailed: boolean;
  usage: TokenUsage;
};

export function artifact(dir: string, attempt: number, kind: "prompt" | "events" | "report" | "agent" | "check"): string {
  const names = {
    prompt: `prompt-${attempt}.md`,
    events: `events-${attempt}.jsonl`,
    report: `report-${attempt}.json`,
    agent: `agent-${attempt}.log`,
    check: `check-${attempt}.log`,
  };
  return join(dir, names[kind]);
}

export function renderPrompt(issue: Issue, progressPath: string): string {
  return readFileSync(join(here, "ralph.md"), "utf8")
    .replaceAll("{{number}}", String(issue.number))
    .replaceAll("{{title}}", issue.title)
    .replaceAll("{{body}}", issue.body || "")
    .replaceAll("{{progress}}", progressPath);
}

function renderFixPrompt(issue: Issue, progressPath: string, log: string, review?: string): string {
  return review
    ? renderReviewFix(issue.number, review, progressPath)
    : renderCheckFix(issue.number, log, progressPath);
}

function agentFailure(run: { code: number; text: string; stderr: string; stopReason: string | null; error: string | null }, parseError?: string): string {
  const parts = [
    run.code !== 0 ? `grok завершился с кодом ${run.code}` : "",
    run.stopReason && run.stopReason !== "end_turn" ? `stopReason=${run.stopReason}` : "",
    run.error || "",
    parseError || "",
    !run.text.trim() && run.stderr.trim() ? run.stderr.trim() : "",
  ].filter(Boolean);
  return parts.join("\n") || "grok не вернул отчет";
}

export async function askAgent(opts: {
  cwd: string;
  dir: string;
  issue: Issue;
  attempt: number;
  prompt: string;
  sessionId?: string;
}): Promise<AgentAsk> {
  mkdirSync(opts.dir, { recursive: true });
  const promptPath = artifact(opts.dir, opts.attempt, "prompt");
  writeFileSync(promptPath, opts.prompt);
  const resume = Boolean(opts.sessionId);
  console.log(`ralph: grok для #${opts.issue.number}${resume ? " (resume)" : opts.attempt > 1 ? " (повтор)" : ""}`);
  try {
    const launch = {
      cwd: opts.cwd,
      promptPath,
      eventsPath: artifact(opts.dir, opts.attempt, "events"),
      reportPath: artifact(opts.dir, opts.attempt, "report"),
      logPath: artifact(opts.dir, opts.attempt, "agent"),
    };
    const run = resume ? await resumeAgent(opts.sessionId as string, launch) : await runAgent(launch);
    if (resume && run.code !== 0) {
      return { report: failedReport(agentFailure(run)), sessionId: run.sessionId, resumeFailed: true, usage: run.usage };
    }
    if (run.code !== 0 || (run.stopReason && run.stopReason !== "end_turn")) {
      return { report: failedReport(agentFailure(run)), sessionId: run.sessionId, resumeFailed: false, usage: run.usage };
    }
    try {
      return { report: parseReport(run.text), sessionId: run.sessionId, resumeFailed: false, usage: run.usage };
    } catch (error) {
      return {
        report: failedReport(agentFailure(run, error instanceof Error ? error.message : String(error))),
        sessionId: run.sessionId,
        resumeFailed: false,
        usage: run.usage,
      };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { report: failedReport(message), sessionId: null, resumeFailed: resume, usage: emptyUsage() };
  }
}

export async function returnToAgent(opts: {
  cwd: string;
  dir: string;
  issue: Issue;
  attempt: number;
  sessionId: string | null;
  logPath: string;
  review?: string;
  logTail: string;
  progressPath: string;
}): Promise<AgentAsk & { attempt: number }> {
  const fixPrompt = renderFixPrompt(opts.issue, opts.progressPath, opts.logTail, opts.review);
  if (!opts.sessionId) {
    appendRunLog(opts.review ? "sessionId не найден, холодный старт с замечаниями ревью" : "sessionId не найден, холодный старт с логом проверки");
    const started = await askAgent({
      cwd: opts.cwd, dir: opts.dir, issue: opts.issue, attempt: opts.attempt,
      prompt: `${renderPrompt(opts.issue, opts.progressPath)}\n\n${fixPrompt}`,
    });
    return { ...started, attempt: opts.attempt };
  }
  const resumed = await askAgent({
    cwd: opts.cwd, dir: opts.dir, issue: opts.issue, attempt: opts.attempt, prompt: fixPrompt, sessionId: opts.sessionId,
  });
  if (!resumed.resumeFailed) return { ...resumed, attempt: opts.attempt };
  const reason = resumed.report.summary.replace(/\s+/g, " ");
  appendRunLog(`resume не удался (${reason}), холодный старт${opts.review ? " с замечаниями ревью" : " с логом проверки"}`);
  const fallbackAttempt = opts.attempt + 1;
  const started = await askAgent({
    cwd: opts.cwd, dir: opts.dir, issue: opts.issue, attempt: fallbackAttempt,
    prompt: `${renderPrompt(opts.issue, opts.progressPath)}\n\n${fixPrompt}`,
  });
  return { ...started, attempt: fallbackAttempt, usage: addUsage(resumed.usage, started.usage) };
}
