import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { appendRunLog, run } from "./exec.ts";

const here = dirname(fileURLToPath(import.meta.url));

function grokBin(): string {
  return process.env.RALPH_BIN_GROK || "grok";
}

/** На Windows sandbox кроме off выключает always-approve, поэтому там профиль не ставим. */
export function sandboxProfile(): string {
  return process.platform === "win32" ? "off" : "ralph";
}

/** Копирует профиль песочницы ralph в .grok/sandbox.toml текущего репозитория. */
export function installSandboxProfile(cwd: string): void {
  mkdirSync(join(cwd, ".grok"), { recursive: true });
  copyFileSync(join(here, "sandbox.toml"), join(cwd, ".grok", "sandbox.toml"));
}

async function goCacheDir(cwd: string): Promise<string | null> {
  const result = await run("go", ["env", "GOCACHE"], { cwd, log: false });
  const value = result.stdout.trim();
  return result.code === 0 && value ? value : null;
}

function textPiece(event: { type?: string; data?: string; text?: string; result?: string }): string | null {
  if (typeof event.data === "string" && (event.type === "text" || !event.type)) return event.data;
  if (typeof event.text === "string") return event.text;
  if (typeof event.result === "string") return event.result;
  return null;
}

function lastText(events: string): string {
  const blocks: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length === 0) return;
    blocks.push(current.join(""));
    current = [];
  };
  for (const line of events.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line) as { type?: string; data?: string; text?: string; result?: string };
      const piece = textPiece(event);
      if (piece !== null) current.push(piece);
      else flush();
    } catch {
      flush();
      current.push(line);
    }
  }
  flush();
  return blocks.at(-1) || events;
}

export type AgentInspect = {
  text: string;
  stopReason: string | null;
  error: string | null;
};

/** Достает текст ответа, stopReason и error из streaming-json Grok. */
export function inspectAgentEvents(events: string): AgentInspect {
  let stopReason: string | null = null;
  let error: string | null = null;
  for (const line of events.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line) as { type?: string; stopReason?: string; message?: string };
      if (event.type === "end" && typeof event.stopReason === "string") stopReason = event.stopReason;
      if (event.type === "error" && typeof event.message === "string") error = event.message;
    } catch {
      // сырой stderr без JSON уже попадет в lastText
    }
  }
  return { text: lastText(events), stopReason, error };
}

export type AgentRun = {
  code: number;
  text: string;
  stderr: string;
  stopReason: string | null;
  error: string | null;
};

/** Единственное место вызова Grok: песочница, prompt-file, стрим в events.jsonl. */
export async function runAgent(opts: {
  cwd: string;
  promptPath: string;
  eventsPath: string;
  reportPath: string;
}): Promise<AgentRun> {
  const sandbox = sandboxProfile();
  if (sandbox !== "off") installSandboxProfile(opts.cwd);
  const cache = await goCacheDir(opts.cwd);
  const args = [
    "--prompt-file", opts.promptPath,
    "--sandbox", sandbox,
    "--always-approve",
    "--cwd", opts.cwd,
    "--output-format", "streaming-json",
    "--disable-web-search",
    "--no-auto-update",
    "--deny", "Bash(gh*)",
    "--deny", "Bash(git commit*)",
    "--deny", "Bash(git push*)",
    "--deny", "Bash(git switch*)",
    "--deny", "Bash(git checkout*)",
  ];
  if (cache) args.push("--add-dir", cache);
  mkdirSync(dirname(opts.eventsPath), { recursive: true });
  writeFileSync(opts.eventsPath, "");
  appendRunLog(`grok sandbox=${sandbox} prompt=${opts.promptPath}`);
  const output = await run(grokBin(), args, { cwd: opts.cwd, streamPath: opts.eventsPath });
  const raw = output.stdout || output.stderr;
  if (!output.stdout && output.stderr) writeFileSync(opts.eventsPath, output.stderr);
  const inspected = inspectAgentEvents(raw);
  writeFileSync(opts.reportPath, inspected.text);
  if (inspected.stopReason) appendRunLog(`grok stopReason=${inspected.stopReason}`);
  if (inspected.error) appendRunLog(`grok error: ${inspected.error.replace(/\s+/g, " ")}`);
  return {
    code: output.code,
    text: inspected.text,
    stderr: output.stderr,
    stopReason: inspected.stopReason,
    error: inspected.error,
  };
}
