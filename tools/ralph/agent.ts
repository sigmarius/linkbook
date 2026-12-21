import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./exec.ts";

const here = dirname(fileURLToPath(import.meta.url));

function grokBin(): string {
  return process.env.RALPH_BIN_GROK || "grok";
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

function lastText(events: string): string {
  const texts: string[] = [];
  for (const line of events.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line) as { type?: string; data?: string; text?: string; result?: string };
      if (typeof event.data === "string" && (event.type === "text" || !event.type)) texts.push(event.data);
      if (typeof event.text === "string") texts.push(event.text);
      if (typeof event.result === "string") texts.push(event.result);
    } catch {
      texts.push(line);
    }
  }
  return texts.join("") || events;
}

export type AgentRun = { code: number; text: string };

/** Единственное место вызова Grok: песочница, prompt-file, стрим в events.jsonl. */
export async function runAgent(opts: {
  cwd: string;
  promptPath: string;
  eventsPath: string;
  reportPath: string;
}): Promise<AgentRun> {
  installSandboxProfile(opts.cwd);
  const cache = await goCacheDir(opts.cwd);
  const args = [
    "--prompt-file", opts.promptPath,
    "--sandbox", "ralph",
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
  const output = await run(grokBin(), args, { cwd: opts.cwd });
  writeFileSync(opts.eventsPath, output.stdout || output.stderr);
  const text = lastText(output.stdout || output.stderr);
  writeFileSync(opts.reportPath, text);
  return { code: output.code, text };
}

export function readReportFile(path: string): string {
  return readFileSync(path, "utf8");
}
