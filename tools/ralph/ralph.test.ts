import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseMaxFixAttempts } from "./ralph.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ralphTs = join(here, "ralph.ts");

const FEATURE = "demo-feature";
const PHASE_LABEL = `${FEATURE}-phase-2`;

function ralphArgs(phase: string, extra: string[] = []) {
  return ["--feature", FEATURE, "--phase", phase, ...extra];
}

function runRalph(args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  return spawnSync(process.execPath, [ralphTs, ...args], {
    cwd: opts.cwd || process.cwd(),
    env: { ...process.env, ...opts.env },
    encoding: "utf8",
  });
}

function writeStub(dir: string, name: string, source: string) {
  const js = join(dir, `${name}-stub.cjs`);
  writeFileSync(js, source);
  if (process.platform === "win32") {
    writeFileSync(join(dir, `${name}.cmd`), `@echo off\r\n"${process.execPath}" "%~dp0${name}-stub.cjs" %*\r\n`);
  } else {
    const sh = join(dir, name);
    writeFileSync(sh, `#!/usr/bin/env node\nrequire("./${name}-stub.cjs");\n`);
    chmodSync(sh, 0o755);
  }
}

function git(cwd: string, args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
}

function setupRepo() {
  const root = mkdtempSync(join(tmpdir(), "ralph-"));
  const origin = join(root, "origin.git");
  const repo = join(root, "repo");
  const stubs = join(root, "stubs");
  mkdirSync(origin);
  mkdirSync(repo);
  mkdirSync(stubs);
  git(origin, ["init", "--bare"]);
  git(repo, ["init", "-b", "main"]);
  git(repo, ["config", "user.email", "ralph@example.test"]);
  git(repo, ["config", "user.name", "Ralph"]);
  writeFileSync(join(repo, "README.md"), "init\n");
  writeFileSync(join(repo, ".gitignore"), ".ralph/\n.grok/\nralph-make-fails.txt\nralph-grok-calls.txt\nralph-grok-args.txt\nralph-grok-log.txt\nralph-review-calls.txt\nralph-review-args.txt\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-m", "chore: init"]);
  git(repo, ["remote", "add", "origin", origin]);
  git(repo, ["push", "-u", "origin", "main"]);
  const statePath = join(root, "gh-state.json");
  writeFileSync(statePath, JSON.stringify({
    issues: [{
      number: 11,
      title: "stub task",
      body: "## Критерии готовности\n\n- [ ] сделать stub\n\n## Зависимости\n\nнет\n",
      labels: [{ name: PHASE_LABEL }],
      state: "OPEN",
    }],
    comments: [],
    prs: [],
    milestones: [{ title: "demo-feature" }],
  }, null, 2));
  writeStub(stubs, "gh", GH_STUB);
  writeStub(stubs, "grok", GROK_STUB);
  writeStub(stubs, "make", MAKE_STUB);
  return { root, repo, stubs, statePath };
}

function envFor(setup: ReturnType<typeof setupRepo>, extra: NodeJS.ProcessEnv = {}) {
  return {
    PATH: `${setup.stubs}${process.platform === "win32" ? ";" : ":"}${process.env.PATH}`,
    RALPH_GH_STATE: setup.statePath,
    RALPH_MAKE_FAILS: extra.RALPH_MAKE_FAILS || "0",
    RALPH_GROK_STATUS: extra.RALPH_GROK_STATUS || "done",
    RALPH_NOTIFY: extra.RALPH_NOTIFY || "0",
    ...extra,
  };
}

function runDir(repo: string): string {
  const stamp = readdirSync(join(repo, ".ralph", "runs"))[0];
  return join(repo, ".ralph", "runs", stamp);
}

function issueDir(repo: string, issue = 11): string {
  return join(runDir(repo), `issue-${issue}`);
}

function writeFailingHook(repo: string) {
  const hook = join(repo, ".git", "hooks", "pre-commit");
  // Git for Windows запускает hook через sh, поэтому фикстура одна и для Unix, и для Windows.
  writeFileSync(hook, "#!/bin/sh\necho lefthook failed\nexit 1\n");
  chmodSync(hook, 0o755);
}

const GH_STUB = `
const fs = require("fs");
const statePath = process.env.RALPH_GH_STATE;
const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
const args = process.argv.slice(2);
const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
if (args[0] === "api") {
  const joined = args.join(" ");
  if (joined.includes("/milestones")) {
    const items = state.milestones || [];
    process.stdout.write(JSON.stringify(args.includes("--slurp") ? [items] : items));
    process.exit(0);
  }
  const endpoint = args.find((item) => String(item).includes("/issues?")) || "";
  const wantClosed = /[?&]state=closed(?:&|$)/.test(endpoint);
  const labelMatch = endpoint.match(/[?&]labels=([^&]+)/);
  const label = labelMatch ? decodeURIComponent(labelMatch[1]) : "";
  const stale = process.env.RALPH_GH_STALE_OPEN === "1";
  const picked = state.issues.filter((issue) => {
    const hasLabel = !label || (issue.labels || []).some((item) => item.name === label);
    if (!hasLabel) return false;
    if (stale && issue.number === 11) return !wantClosed;
    return wantClosed ? issue.state === "CLOSED" : issue.state === "OPEN";
  });
  process.stdout.write(JSON.stringify(args.includes("--slurp") ? [picked] : picked));
} else if (args[0] === "issue" && args[1] === "view") {
  const issue = state.issues.find((item) => String(item.number) === args[2]);
  const staleOpen = process.env.RALPH_GH_STALE_OPEN === "1" && String(args[2]) === "11";
  process.stdout.write(JSON.stringify({ state: staleOpen ? "OPEN" : (issue ? issue.state : "OPEN"), body: issue ? issue.body : "" }));
} else if (args[0] === "issue" && args[1] === "close") {
  const issue = state.issues.find((item) => String(item.number) === args[2]);
  if (issue) issue.state = "CLOSED";
  save();
} else if (args[0] === "issue" && args[1] === "comment") {
  const fileIdx = args.indexOf("--body-file");
  const body = fileIdx >= 0 ? fs.readFileSync(args[fileIdx + 1], "utf8") : args[args.indexOf("--body") + 1];
  state.comments.push({ number: args[2], body });
  save();
} else if (args[0] === "issue" && args[1] === "edit") {
  const issue = state.issues.find((item) => String(item.number) === args[2]);
  if (issue && args.includes("--add-label")) issue.labels.push({ name: args[args.indexOf("--add-label") + 1] });
  if (issue && args.includes("--body-file")) issue.body = fs.readFileSync(args[args.indexOf("--body-file") + 1], "utf8");
  save();
} else if (args[0] === "pr" && args[1] === "list") {
  process.stdout.write(JSON.stringify(state.prs));
} else if (args[0] === "pr" && args[1] === "create") {
  const fileIdx = args.indexOf("--body-file");
  const mileIdx = args.indexOf("--milestone");
  state.prs.push({ number: 1, body: fileIdx >= 0 ? fs.readFileSync(args[fileIdx + 1], "utf8") : "", milestone: mileIdx >= 0 ? args[mileIdx + 1] : "" });
  save();
} else if (args[0] === "pr" && args[1] === "edit") {
  process.exit(0);
} else if (args[0] === "pr" && args[1] === "comment") {
  const fileIdx = args.indexOf("--body-file");
  state.prComments = state.prComments || [];
  state.prComments.push({ number: args[2], body: fileIdx >= 0 ? fs.readFileSync(args[fileIdx + 1], "utf8") : "" });
  save();
} else if (args[0] === "label") {
  process.exit(0);
} else {
  process.stderr.write("unexpected gh " + args.join(" "));
  process.exit(1);
}
`;

const GROK_STUB = `
const fs = require("fs");
const args = process.argv.slice(2);
const isReview = args.includes("--tools");
if (isReview) {
  fs.writeFileSync("ralph-review-args.txt", args.join("\\n"));
  const reviewPath = "ralph-review-calls.txt";
  const reviews = fs.existsSync(reviewPath) ? Number(fs.readFileSync(reviewPath, "utf8")) : 0;
  fs.writeFileSync(reviewPath, String(reviews + 1));
  const reviewMode = process.env.RALPH_GROK_REVIEW || "approve";
  if (reviewMode === "invalid" || (reviewMode === "invalid-once" && reviews === 0)) {
    process.stdout.write(JSON.stringify({ type: "text", data: "not json" }) + "\\n");
    process.stdout.write(JSON.stringify({ type: "end", stopReason: "end_turn", sessionId: "rev-" + (reviews + 1) }) + "\\n");
    process.exit(0);
  }
  const blocking = reviewMode === "block" || (reviewMode === "block-then-approve" && reviews === 0);
  const findings = blocking
    ? [{ priority: 1, title: "блокер", body: "надо исправить", file: "agent-change.txt", line: 1 }]
    : (reviewMode === "notes" ? [{ priority: 2, title: "мелочь", body: "можно позже", file: "agent-change.txt", line: 1 }] : []);
  const report = { summary: "review " + reviewMode, criteria: [{ criterion: "сделать stub", met: !blocking, evidence: "stub" }], findings };
  process.stdout.write(JSON.stringify({ type: "text", data: JSON.stringify(report) }) + "\\n");
  const usage = { input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 2, cache_creation_input_tokens: 0 };
  process.stdout.write(JSON.stringify({ type: "usage", usage }) + "\\n");
  process.stdout.write(JSON.stringify({ type: "end", stopReason: "end_turn", sessionId: "rev-" + (reviews + 1), usage }) + "\\n");
  process.exit(0);
}
fs.writeFileSync("ralph-grok-args.txt", args.join("\\n"));
fs.appendFileSync("ralph-grok-log.txt", args.join(" ") + "\\n");
const path = "ralph-grok-calls.txt";
const calls = fs.existsSync(path) ? Number(fs.readFileSync(path, "utf8")) : 0;
fs.writeFileSync(path, String(calls + 1));
if (process.env.RALPH_GROK_RESUME_FAIL && args.includes("--resume")) {
  process.stderr.write("session not found");
  process.exit(1);
}
if (process.env.RALPH_GROK_CANCEL) {
  process.stdout.write(JSON.stringify({ type: "text", data: "смотрю код" }) + "\\n");
  process.stdout.write(JSON.stringify({ type: "end", stopReason: "cancelled" }) + "\\n");
  process.exit(0);
}
const mode = process.env.RALPH_GROK_STATUS || "done";
let status = mode;
if (mode === "blocked-then-done" || mode === "done-then-failed" || mode === "done-then-blocked" || mode === "failed-then-done") {
  status = mode === "blocked-then-done"
    ? (calls === 0 ? "blocked" : "done")
    : mode === "done-then-failed"
      ? (calls === 0 ? "done" : "failed")
      : mode === "failed-then-done"
        ? (calls === 0 ? "failed" : "done")
        : (calls === 1 ? "blocked" : "done");
}
if (status !== "blocked") fs.writeFileSync("agent-change.txt", process.env.RALPH_GROK_STATIC ? "changed" : ("changed " + Date.now()));
const report = { status, summary: "stub " + status + " сделать stub", commit_message: "feat: закрывает stub задачу" };
process.stdout.write(JSON.stringify({ type: "text", data: JSON.stringify(report) }) + "\\n");
const usage = { input_tokens: 10, output_tokens: 4, cache_read_input_tokens: 2, cache_creation_input_tokens: 0 };
process.stdout.write(JSON.stringify({ type: "usage", usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) + "\\n");
process.stdout.write(JSON.stringify({ type: "usage", usage }) + "\\n");
const end = { type: "end", stopReason: "end_turn", usage };
if (!process.env.RALPH_GROK_NO_SESSION) end.sessionId = "sess-" + (calls + 1);
process.stdout.write(JSON.stringify(end) + "\\n");
if (process.env.RALPH_GROK_EXIT) process.exit(Number(process.env.RALPH_GROK_EXIT));
`;

const MAKE_STUB = `
const fs = require("fs");
const path = "ralph-make-fails.txt";
let left = Number(process.env.RALPH_MAKE_FAILS || "0");
if (fs.existsSync(path)) left = Number(fs.readFileSync(path, "utf8"));
if (left > 0) {
  fs.writeFileSync(path, String(left - 1));
  process.stderr.write("make failed");
  process.exit(1);
}
`;

describe("ralph cli", () => {
  it("без --feature и --phase завершается ошибкой", () => {
    const result = runRalph([]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--feature/);
  });

  it("старый запуск только с --phase завершается ошибкой", () => {
    const result = runRalph(["--phase", "1"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--feature/);
  });

  it("без --phase завершается ошибкой", () => {
    const result = runRalph(["--feature", FEATURE]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--phase/);
  });

  it("опасный номер фазы завершается ошибкой", () => {
    const result = runRalph(["--feature", FEATURE, "--phase", "../x"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /фаза должна быть целым положительным числом/);
  });

  it("битый slug фичи завершается ошибкой", () => {
    const result = runRalph(["--feature", "../x", "--phase", "2"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /фич/);
  });

  it("фаза без записи в конфиге проходит dry-run", () => {
    const setup = setupRepo();
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    state.issues[0].labels = [{ name: `${FEATURE}-phase-3` }];
    writeFileSync(setup.statePath, JSON.stringify(state, null, 2));
    const result = runRalph(ralphArgs("3", ["--dry-run"]), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /фича: demo-feature/);
    assert.match(result.stdout, /метка: demo-feature-phase-3/);
    assert.match(result.stdout, /ветка фазы: demo-feature-phase-3/);
    assert.match(result.stdout, /журнал: docs\/ralph\/progress\/demo-feature-phase-3.md/);
  });

  it("битый max-iterations завершается ошибкой", () => {
    const result = runRalph(ralphArgs("2", ["--max-iterations", "abc"]));
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--max-iterations должен быть целым положительным числом/);
  });

  it("maxFixAttempts принимает только целое положительное число", () => {
    assert.equal(parseMaxFixAttempts(3), 3);
    assert.throws(() => parseMaxFixAttempts(0), /maxFixAttempts/);
    assert.throws(() => parseMaxFixAttempts(1.5), /maxFixAttempts/);
    assert.throws(() => parseMaxFixAttempts("3"), /maxFixAttempts/);
  });
});

describe("ralph loop stubs", () => {
  it("dry-run без задач все равно печатает фичу и журнал", () => {
    const setup = setupRepo();
    writeFileSync(setup.statePath, JSON.stringify({ issues: [], comments: [], prs: [], milestones: [{ title: FEATURE }] }, null, 2));
    const result = runRalph(ralphArgs("2", ["--dry-run"]), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /фича: demo-feature/);
    assert.match(result.stdout, /метка: demo-feature-phase-2/);
    assert.match(result.stdout, /журнал: docs\/ralph\/progress\/demo-feature-phase-2.md/);
    assert.match(result.stdout, /нет подходящих задач/);
  });

  it("dry-run не создает ветку и не зовет grok", () => {
    const setup = setupRepo();
    const before = git(setup.repo, ["branch", "--list"]);
    const result = runRalph(ralphArgs("2", ["--dry-run"]), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /задача #11/);
    assert.match(result.stdout, /preflight: make check, make test/);
    assert.match(result.stdout, /--resume <sessionId>/);
    assert.match(result.stdout, /grok review:/);
    assert.match(result.stdout, /--tools read_file,grep,list_dir/);
    assert.equal(git(setup.repo, ["branch", "--list"]), before);
  });

  it("done и зеленые проверки коммитят, мержат и закрывают issue", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2", ["--max-iterations", "3"]), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "CLOSED");
    assert.match(state.issues[0].body, /- \[x\] сделать stub/);
    assert.equal(state.prs.length, 1);
    assert.equal(state.prs[0].milestone, FEATURE);
    git(setup.repo, ["switch", PHASE_LABEL]);
    assert.match(git(setup.repo, ["log", "--oneline"]), /закрывает stub задачу/);
    assert.equal(existsSync(join(issueDir(setup.repo), "prompt-1.md")), true);
    assert.equal(existsSync(join(issueDir(setup.repo), "events-1.jsonl")), true);
    assert.equal(existsSync(join(issueDir(setup.repo), "report-1.json")), true);
    assert.equal(existsSync(join(issueDir(setup.repo), "agent-1.log")), true);
    assert.equal(existsSync(join(issueDir(setup.repo), "check-1.log")), true);
    assert.equal(existsSync(join(issueDir(setup.repo), "review-1.diff")), true);
    assert.equal(existsSync(join(issueDir(setup.repo), "review-1.jsonl")), true);
    assert.equal(existsSync(join(issueDir(setup.repo), "review-1.json")), true);
    assert.equal(existsSync(join(runDir(setup.repo), "preflight.log")), true);
    assert.equal(existsSync(join(runDir(setup.repo), "summary.md")), true);
    assert.match(result.stdout.trim().split(/\r?\n/).at(-1) || "", /summary\.md$/);
    const summary = readFileSync(join(runDir(setup.repo), "summary.md"), "utf8");
    assert.match(summary, /фича: demo-feature/);
    assert.match(summary, /## Что сделано/);
    assert.match(summary, /#11 stub task - stub done сделать stub/);
    assert.match(summary, /## Прогон/);
    assert.match(summary, /причина остановки: задачи кончились/);
    assert.equal(existsSync(join(setup.repo, "docs", "ralph", "progress", "demo-feature-phase-2.md")), true);
    assert.match(readFileSync(join(issueDir(setup.repo), "prompt-1.md"), "utf8"), /docs\/ralph\/progress\/demo-feature-phase-2.md/);
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /Ревью, раунд 1/);
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /\*\*approve\*\*/);
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /замечания ревью - выше/);
    const reviewArgs = readFileSync(join(setup.repo, "ralph-review-args.txt"), "utf8");
    assert.match(reviewArgs, /--tools\nread_file,grep,list_dir/);
    assert.doesNotMatch(reviewArgs, /--resume/);
    assert.doesNotMatch(reviewArgs, /--add-dir/);
    const wantReview = process.platform === "win32" ? "off" : "read-only";
    assert.match(reviewArgs, new RegExp(`--sandbox\\n${wantReview}`));
  });

  it("не берет ту же задачу повторно, если GitHub еще отдает ее открытой", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2", ["--max-iterations", "3"]), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GH_STALE_OPEN: "1" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const summary = readFileSync(join(runDir(setup.repo), "summary.md"), "utf8");
    assert.equal((summary.match(/#11 stub task/g) || []).length, 1);
    const grokCalls = readFileSync(join(setup.repo, "ralph-grok-calls.txt"), "utf8");
    assert.equal(grokCalls.trim(), "1");
    assert.match(summary, /причина остановки: задачи кончились/);
  });

  it("красная проверка возвращает агента через resume той же сессии", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2", ["--skip-preflight"]), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_MAKE_FAILS: "2" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "CLOSED");
    const dir = issueDir(setup.repo);
    const prompt = readFileSync(join(dir, "prompt-2.md"), "utf8");
    assert.match(prompt, /Внешняя проверка задачи #11 упала/);
    assert.match(prompt, /make failed|make check|lefthook/);
    const log = readFileSync(join(setup.repo, "ralph-grok-log.txt"), "utf8");
    assert.match(log, /--resume sess-1/);
    assert.equal(existsSync(join(dir, "prompt-1.md")), true);
    assert.equal(existsSync(join(dir, "check-2.log")), true);
  });

  it("после maxFixAttempts красных возвратов задача помечается ralph-failed", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2", ["--skip-preflight"]), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_MAKE_FAILS: "20" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "OPEN");
    assert.ok(state.issues[0].labels.some((label: { name: string }) => label.name === "ralph-failed"));
    assert.ok(state.comments.length > 0);
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /проверка красная/);
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /git stash apply /);
    const calls = Number(readFileSync(join(setup.repo, "ralph-grok-calls.txt"), "utf8"));
    assert.equal(calls, 4);
  });

  it("без sessionId делает холодный старт с логом проверки", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2", ["--skip-preflight"]), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_MAKE_FAILS: "2", RALPH_GROK_NO_SESSION: "1" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const log = readFileSync(join(runDir(setup.repo), "run.log"), "utf8");
    assert.match(log, /sessionId не найден/);
    const grokLog = readFileSync(join(setup.repo, "ralph-grok-log.txt"), "utf8");
    assert.doesNotMatch(grokLog, /--resume/);
    const prompt = readFileSync(join(issueDir(setup.repo), "prompt-2.md"), "utf8");
    assert.match(prompt, /Внешняя проверка задачи #11 упала/);
  });

  it("падение resume дает холодный старт и пишет причину в run.log", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2", ["--skip-preflight"]), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_MAKE_FAILS: "2", RALPH_GROK_RESUME_FAIL: "1" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const log = readFileSync(join(runDir(setup.repo), "run.log"), "utf8");
    assert.match(log, /resume не удался/);
    const grokLog = readFileSync(join(setup.repo, "ralph-grok-log.txt"), "utf8");
    assert.match(grokLog, /--resume sess-1/);
    const lines = grokLog.trim().split(/\r?\n/);
    assert.equal(lines.length, 3);
    assert.doesNotMatch(lines[2], /--resume/);
  });

  it("blocked ставит метку и не закрывает задачу", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_STATUS: "blocked" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "OPEN");
    assert.ok(state.issues[0].labels.some((label: { name: string }) => label.name === "blocked"));
  });

  it("blocked берет следующую задачу", () => {
    const setup = setupRepo();
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    state.issues.push({
      number: 12, title: "second", body: "## Зависимости\n\nнет\n", labels: [{ name: PHASE_LABEL }], state: "OPEN",
    });
    writeFileSync(setup.statePath, JSON.stringify(state, null, 2));
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_STATUS: "blocked-then-done" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const after = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(after.issues[0].state, "OPEN");
    assert.equal(after.issues[1].state, "CLOSED");
  });

  it("blocked после resume берет следующую задачу", () => {
    const setup = setupRepo();
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    state.issues.push({
      number: 12, title: "second", body: "## Критерии готовности\n\n- [ ] сделать stub\n\n## Зависимости\n\nнет\n", labels: [{ name: PHASE_LABEL }], state: "OPEN",
    });
    writeFileSync(setup.statePath, JSON.stringify(state, null, 2));
    const result = runRalph(ralphArgs("2", ["--skip-preflight"]), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_MAKE_FAILS: "2", RALPH_GROK_STATUS: "done-then-blocked" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const after = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(after.issues[0].state, "OPEN");
    assert.ok(after.issues[0].labels.some((label: { name: string }) => label.name === "blocked"));
    assert.equal(after.issues[1].state, "CLOSED");
  });

  it("нет подходящих задач - цикл завершается", () => {
    const setup = setupRepo();
    writeFileSync(setup.statePath, JSON.stringify({ issues: [], comments: [], prs: [], milestones: [{ title: FEATURE }] }, null, 2));
    const result = runRalph(ralphArgs("2"), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(git(setup.repo, ["branch", "--list", "issue-11-demo-feature-phase-2"]).trim(), "");
  });

  it("max-iterations останавливает цикл", () => {
    const setup = setupRepo();
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    state.issues.push({
      number: 12, title: "second", body: "## Зависимости\n\nнет\n", labels: [{ name: PHASE_LABEL }], state: "OPEN",
    });
    writeFileSync(setup.statePath, JSON.stringify(state, null, 2));
    const result = runRalph(ralphArgs("2", ["--max-iterations", "1"]), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const after = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(after.issues.filter((issue: { state: string }) => issue.state === "CLOSED").length, 1);
  });

  it("на Windows зовет grok с sandbox off, иначе с профилем ralph", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const args = readFileSync(join(setup.repo, "ralph-grok-args.txt"), "utf8");
    const want = process.platform === "win32" ? "off" : "ralph";
    assert.match(args, new RegExp(`--sandbox\\n${want}`));
    assert.match(args, /--always-approve/);
  });

  it("resume на Windows тоже идет с sandbox off", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2", ["--skip-preflight"]), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_MAKE_FAILS: "2" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const args = readFileSync(join(setup.repo, "ralph-grok-args.txt"), "utf8");
    const want = process.platform === "win32" ? "off" : "ralph";
    assert.match(args, /--resume/);
    assert.match(args, new RegExp(`--sandbox\\n${want}`));
  });

  it("cancelled от grok помечает задачу ralph-failed", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_CANCEL: "1" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "OPEN");
    assert.ok(state.issues[0].labels.some((label: { name: string }) => label.name === "ralph-failed"));
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /stopReason=cancelled/);
  });

  it("ненулевой код grok помечает задачу даже при валидном JSON", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_EXIT: "1" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "OPEN");
    assert.ok(state.comments.length > 0);
    assert.equal(state.prs.length, 0);
  });

  it("после стопа создает PR если фаза уже впереди main", () => {
    const setup = setupRepo();
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    state.issues.push({
      number: 12, title: "second", body: "## Критерии готовности\n\n- [ ] сделать stub\n\n## Зависимости\n\nнет\n", labels: [{ name: PHASE_LABEL }], state: "OPEN",
    });
    writeFileSync(setup.statePath, JSON.stringify(state, null, 2));
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_STATUS: "done-then-failed" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const after = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(after.issues[0].state, "CLOSED");
    assert.equal(after.issues[1].state, "OPEN");
    assert.equal(after.prs.length, 1);
  });

  it("повторно берет уже существующую ветку задачи", () => {
    const setup = setupRepo();
    git(setup.repo, ["switch", "-c", PHASE_LABEL]);
    git(setup.repo, ["push", "-u", "origin", PHASE_LABEL]);
    git(setup.repo, ["switch", "-c", "issue-11-demo-feature-phase-2"]);
    git(setup.repo, ["switch", "main"]);
    const result = runRalph(ralphArgs("2"), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "CLOSED");
  });

  it("подтягивает ветку фазы с origin", () => {
    const setup = setupRepo();
    git(setup.repo, ["switch", "-c", PHASE_LABEL]);
    writeFileSync(join(setup.repo, "from-origin.txt"), "remote\n");
    git(setup.repo, ["add", "-A"]);
    git(setup.repo, ["commit", "-m", "feat: двигает фазу на origin"]);
    git(setup.repo, ["push", "-u", "origin", PHASE_LABEL]);
    git(setup.repo, ["reset", "--hard", "main"]);
    git(setup.repo, ["switch", "main"]);
    const result = runRalph(ralphArgs("2"), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    git(setup.repo, ["switch", PHASE_LABEL]);
    assert.match(git(setup.repo, ["log", "--oneline"]), /двигает фазу на origin/);
  });

  it("падение pre-commit считается красной проверкой и возвращает агента", () => {
    const setup = setupRepo();
    writeFailingHook(setup.repo);
    const result = runRalph(ralphArgs("2"), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "OPEN");
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /проверка красная/);
    const grokLog = readFileSync(join(setup.repo, "ralph-grok-log.txt"), "utf8");
    assert.match(grokLog, /--resume sess-1/);
    const prompt = readFileSync(join(issueDir(setup.repo), "prompt-2.md"), "utf8");
    assert.match(prompt, /lefthook failed|hook/i);
  });

  it("создает PR фазы если ветка уже впереди main", () => {
    const setup = setupRepo();
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    state.issues[0].state = "CLOSED";
    writeFileSync(setup.statePath, JSON.stringify(state, null, 2));
    git(setup.repo, ["switch", "-c", PHASE_LABEL]);
    writeFileSync(join(setup.repo, "phase.txt"), "ahead\n");
    git(setup.repo, ["add", "-A"]);
    git(setup.repo, ["commit", "-m", "feat: двигает фазу"]);
    git(setup.repo, ["push", "-u", "origin", PHASE_LABEL]);
    git(setup.repo, ["switch", "main"]);
    const result = runRalph(ralphArgs("2"), { cwd: setup.repo, env: envFor(setup) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const after = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(after.prs.length, 1);
  });

  it("блокирующее ревью возвращает исполнителя через resume", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_REVIEW: "block-then-approve" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "CLOSED");
    const prompt = readFileSync(join(issueDir(setup.repo), "prompt-2.md"), "utf8");
    assert.match(prompt, /Ревью задачи #11/);
    assert.match(prompt, /блокер/);
    const grokLog = readFileSync(join(setup.repo, "ralph-grok-log.txt"), "utf8");
    assert.match(grokLog, /--resume sess-1/);
    const reviewPrompt = readFileSync(join(issueDir(setup.repo), "review-prompt-2.md"), "utf8");
    assert.match(reviewPrompt, /блокер/);
    assert.match(readFileSync(join(runDir(setup.repo), "summary.md"), "utf8"), /найдено и закрыто P1: 1/);
  });

  it("невалидный JSON ревьюера повторяется один раз и помечает ralph-failed", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_REVIEW: "invalid" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "OPEN");
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /ревью не удалось/);
    assert.equal(Number(readFileSync(join(setup.repo, "ralph-review-calls.txt"), "utf8")), 2);
    git(setup.repo, ["switch", "issue-11-demo-feature-phase-2"]);
    assert.doesNotMatch(git(setup.repo, ["log", "--oneline"]), /закрывает stub задачу/);
  });

  it("один повтор ревьюера после битого JSON все же закрывает задачу", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_REVIEW: "invalid-once" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "CLOSED");
    assert.equal(Number(readFileSync(join(setup.repo, "ralph-review-calls.txt"), "utf8")), 2);
  });

  it("review.enabled false коммитит без ревьюера", () => {
    const setup = setupRepo();
    const cfgPath = join(setup.root, "ralph-off.json");
    writeFileSync(cfgPath, JSON.stringify({
      maxFixAttempts: 3,
      review: { enabled: false, blockingPriorities: [0, 1] },
      maxIterations: 10,
      checks: ["make check", "make test"],
    }));
    const result = runRalph(ralphArgs("2"), { cwd: setup.repo, env: envFor(setup, { RALPH_CONFIG: cfgPath }) });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "CLOSED");
    assert.equal(existsSync(join(issueDir(setup.repo), "review-1.diff")), false);
    assert.equal(existsSync(join(setup.repo, "ralph-review-calls.txt")), false);
  });

  it("неблокирующие находки попадают в комментарий ревью, не в закрытие", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_REVIEW: "notes" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(state.issues[0].state, "CLOSED");
    const bodies = state.comments.map((item: { body: string }) => item.body).join("\n");
    assert.match(bodies, /Ревью, раунд 1/);
    assert.match(bodies, /\*\*approve\*\*/);
    assert.match(bodies, /agent-change.txt:1/);
    assert.match(bodies, /замечания ревью - выше/);
    assert.doesNotMatch(bodies, /Неблокирующие замечания ревью/);
    assert.match(readFileSync(join(runDir(setup.repo), "summary.md"), "utf8"), /P2\/P3, можно поправить до мержа: `#11` `agent-change.txt` - мелочь/);
  });

  it("без milestone останавливается до задач", () => {
    const setup = setupRepo();
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    state.milestones = [];
    writeFileSync(setup.statePath, JSON.stringify(state, null, 2));
    const result = runRalph(ralphArgs("2"), { cwd: setup.repo, env: envFor(setup) });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr + result.stdout, /нет milestone demo-feature/);
    assert.equal(existsSync(join(setup.repo, "ralph-grok-calls.txt")), false);
  });

  it("красный preflight не зовет grok", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_MAKE_FAILS: "2" }),
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr + result.stdout, /окружение или ветка фазы уже красные/);
    assert.equal(existsSync(join(setup.repo, "ralph-grok-calls.txt")), false);
    assert.match(readFileSync(join(runDir(setup.repo), "summary.md"), "utf8"), /причина остановки: preflight/);
  });

  it("failed берет следующую задачу", () => {
    const setup = setupRepo();
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    state.issues.push({
      number: 12, title: "second", body: "## Критерии готовности\n\n- [ ] сделать stub\n\n## Зависимости\n\nнет\n", labels: [{ name: PHASE_LABEL }], state: "OPEN",
    });
    writeFileSync(setup.statePath, JSON.stringify(state, null, 2));
    const result = runRalph(ralphArgs("2"), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_GROK_STATUS: "failed-then-done" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const after = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.equal(after.issues[0].state, "OPEN");
    assert.ok(after.issues[0].labels.some((label: { name: string }) => label.name === "ralph-failed"));
    assert.equal(after.issues[1].state, "CLOSED");
  });

  it("нет прогресса помечает ralph-failed без лишних возвратов", () => {
    const setup = setupRepo();
    const result = runRalph(ralphArgs("2", ["--skip-preflight"]), {
      cwd: setup.repo,
      env: envFor(setup, { RALPH_MAKE_FAILS: "20", RALPH_GROK_STATIC: "1" }),
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const state = JSON.parse(readFileSync(setup.statePath, "utf8"));
    assert.ok(state.issues[0].labels.some((label: { name: string }) => label.name === "ralph-failed"));
    assert.match(state.comments.map((item: { body: string }) => item.body).join("\n"), /нет прогресса/);
    const calls = Number(readFileSync(join(setup.repo, "ralph-grok-calls.txt"), "utf8"));
    assert.equal(calls, 2);
  });
});
