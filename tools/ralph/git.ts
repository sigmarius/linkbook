import { run } from "./exec.ts";

async function git(args: string[], cwd: string) {
  return run("git", args, { cwd });
}

async function gitOk(args: string[], cwd: string): Promise<string> {
  const result = await git(args, cwd);
  if (result.code !== 0) throw new Error(result.stderr || result.stdout || `git ${args.join(" ")}`);
  return result.stdout;
}

/** Останавливает цикл, если в рабочей копии есть незакоммиченные изменения. */
export async function assertClean(cwd: string): Promise<void> {
  const status = await gitOk(["status", "--porcelain"], cwd);
  if (status.trim()) throw new Error("рабочая копия грязная, Ralph остановлен");
}

async function branchExists(name: string, cwd: string): Promise<boolean> {
  const local = await git(["show-ref", "--verify", "--quiet", `refs/heads/${name}`], cwd);
  if (local.code === 0) return true;
  const remote = await git(["show-ref", "--verify", "--quiet", `refs/remotes/origin/${name}`], cwd);
  return remote.code === 0;
}

/** Создает ветку фазы от актуальной main и пушит ее, если ветки еще нет. */
export async function ensurePhaseBranch(name: string, cwd: string): Promise<void> {
  await gitOk(["fetch", "origin"], cwd);
  if (await branchExists(name, cwd)) {
    const local = await git(["show-ref", "--verify", "--quiet", `refs/heads/${name}`], cwd);
    if (local.code !== 0) await gitOk(["switch", "-c", name, "--track", `origin/${name}`], cwd);
    else {
      await gitOk(["switch", name], cwd);
      const remote = await git(["show-ref", "--verify", "--quiet", `refs/remotes/origin/${name}`], cwd);
      if (remote.code === 0) await gitOk(["pull", "--ff-only", "origin", name], cwd);
    }
    return;
  }
  await gitOk(["switch", "main"], cwd);
  await gitOk(["pull", "--ff-only", "origin", "main"], cwd);
  await gitOk(["switch", "-c", name], cwd);
  await gitOk(["push", "-u", "origin", name], cwd);
}

/** Имя ветки задачи: issue-<номер>-<ветка фазы>. */
export function issueBranchName(issue: number, phaseBranch: string): string {
  return `issue-${issue}-${phaseBranch}`;
}

/** Создает ветку задачи от фазы или переключается на уже существующую после стопа. */
export async function startIssueBranch(issue: number, phaseBranch: string, cwd: string): Promise<string> {
  const branch = issueBranchName(issue, phaseBranch);
  await gitOk(["switch", phaseBranch], cwd);
  const exists = await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], cwd);
  if (exists.code === 0) await gitOk(["switch", branch], cwd);
  else await gitOk(["switch", "-c", branch], cwd);
  return branch;
}

/** Коммитит все изменения. Падение pre-commit считается ошибкой коммита. */
export async function commitAll(message: string, cwd: string): Promise<{ ok: boolean; output: string }> {
  await git(["add", "-A"], cwd);
  const result = await git(["commit", "-m", message], cwd);
  return { ok: result.code === 0, output: `${result.stdout}\n${result.stderr}` };
}

/** Вливает ветку задачи в ветку фазы через merge --no-ff. */
export async function mergeIssueIntoPhase(issueBranch: string, phaseBranch: string, cwd: string): Promise<void> {
  await gitOk(["switch", phaseBranch], cwd);
  await gitOk(["merge", "--no-ff", issueBranch, "-m", `merge: вливает ${issueBranch} в ${phaseBranch}`], cwd);
}

export async function pushPhase(phaseBranch: string, cwd: string): Promise<void> {
  await gitOk(["push", "origin", phaseBranch], cwd);
}

export async function switchPhase(phaseBranch: string, cwd: string, force = false): Promise<void> {
  await gitOk(force ? ["switch", "-f", phaseBranch] : ["switch", phaseBranch], cwd);
}

export async function isDirty(cwd: string): Promise<boolean> {
  const status = await gitOk(["status", "--porcelain"], cwd);
  return status.trim().length > 0;
}

export async function changedFiles(cwd: string): Promise<string[]> {
  const out = await gitOk(["diff", "--name-only", "main...HEAD"], cwd);
  return out.split("\n").map((line) => line.trim()).filter(Boolean);
}

/** Ветка фазы есть локально и содержит коммиты, которых нет в main. */
export async function branchAheadOfMain(branch: string, cwd: string): Promise<boolean> {
  const local = await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], cwd);
  if (local.code !== 0) return false;
  const count = await gitOk(["rev-list", "--count", `main..${branch}`], cwd);
  return Number(count.trim()) > 0;
}
