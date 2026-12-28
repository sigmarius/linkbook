import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type RunResult = {
  code: number;
  stdout: string;
  stderr: string;
  ms: number;
};

type RunOpts = {
  cwd?: string;
  stdin?: string;
  logPath?: string;
  log?: boolean;
  shell?: boolean;
  env?: NodeJS.ProcessEnv;
  streamPath?: string;
};

let runLog = "";

/** Задает общий run.log текущего запуска Ralph. */
export function setRunLog(path: string): void {
  runLog = path;
  mkdirSync(dirname(path), { recursive: true });
}

function binName(name: string): string {
  const key = `RALPH_BIN_${name.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}`;
  return process.env[key] || name;
}

function shouldLog(command: string, flag?: boolean): boolean {
  if (flag === false) return false;
  if (flag === true) return true;
  return /^(gh|git|grok)(\s|$)/.test(command);
}

/** На Windows cmd.exe иначе режет аргументы с пробелами: commit -m, comment --body. Имя команды не кавычить - иначе не находится gh.cmd/grok.cmd. */
function quoteWinArg(value: string): string {
  if (value === "") return '""';
  if (!/[\s"&<>|^%]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

function spawnTarget(file: string, args: string[], shell: boolean): { command: string; argv: string[]; shell: boolean } {
  const useShell = shell || process.platform === "win32";
  if (process.platform === "win32" && useShell && args.length > 0) {
    return { command: [quoteWinArg(file), ...args.map(quoteWinArg)].join(" "), argv: [], shell: true };
  }
  return { command: file, argv: args, shell: useShell };
}

function writeLog(line: string, logPath?: string): void {
  const target = logPath || runLog;
  if (!target) return;
  mkdirSync(dirname(target), { recursive: true });
  appendFileSync(target, `${line}\n`);
}

function clip(text: string, max = 500): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}...`;
}

/** Пишет одну строку лога: команда, код возврата, длительность. */
export function logCommand(command: string, code: number, ms: number, logPath?: string): void {
  writeLog(`${command} exit=${code} ms=${ms}`, logPath);
}

/** Дописывает строку в run.log текущего запуска. */
export function appendRunLog(line: string): void {
  writeLog(line);
}

/** Запускает внешнюю команду и при необходимости пишет строку в лог. */
export function run(command: string, args: string[] = [], opts: RunOpts = {}): Promise<RunResult> {
  const started = Date.now();
  const file = opts.shell ? command : binName(command);
  const argv = opts.shell ? [] : args;
  const shown = opts.shell ? command : [command, ...args].join(" ");
  const target = spawnTarget(file, argv, Boolean(opts.shell));
  const logThis = shouldLog(shown, opts.log);
  if (logThis) writeLog(`${shown} start`, opts.logPath);
  if (opts.streamPath) {
    mkdirSync(dirname(opts.streamPath), { recursive: true });
    appendFileSync(opts.streamPath, "");
  }
  return new Promise((resolve, reject) => {
    const child = spawn(target.command, target.argv, {
      cwd: opts.cwd,
      env: opts.env || process.env,
      shell: target.shell,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    // StringDecoder держит хвост незавершенного UTF-8 между чанками pipe.
    // Иначе String(chunk) на разрезанной кириллице дает U+FFFD, и git diff
    // до/после ревью расходится при том же индексе.
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (opts.streamPath) appendFileSync(opts.streamPath, chunk);
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const ms = Date.now() - started;
      const exit = code ?? 1;
      if (logThis) {
        writeLog(`${shown} exit=${exit} ms=${ms}`, opts.logPath);
        if (exit !== 0 && stderr.trim()) writeLog(`${command} stderr: ${clip(stderr)}`, opts.logPath);
      }
      resolve({ code: exit, stdout, stderr, ms });
    });
    if (opts.stdin !== undefined) child.stdin.end(opts.stdin);
    else child.stdin.end();
  });
}

/** Корень git-репозитория. */
export async function repoRoot(cwd = process.cwd()): Promise<string> {
  const result = await run("git", ["rev-parse", "--show-toplevel"], { cwd, log: false });
  if (result.code !== 0) throw new Error(result.stderr || "git rev-parse failed");
  return result.stdout.trim();
}
