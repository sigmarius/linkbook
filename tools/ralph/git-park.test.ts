import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { diffHash, parkFailedChanges } from "./git-park.ts";

function git(cwd: string, args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
}

function setupRepo() {
  const repo = mkdtempSync(join(tmpdir(), "ralph-git-"));
  git(repo, ["init", "-b", "main"]);
  git(repo, ["config", "user.email", "ralph@example.test"]);
  git(repo, ["config", "user.name", "Ralph"]);
  writeFileSync(join(repo, "README.md"), "init\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-m", "chore: init"]);
  git(repo, ["switch", "-c", "demo-feature-phase-2"]);
  git(repo, ["switch", "-c", "issue-11-demo-feature-phase-2"]);
  return repo;
}

describe("diffHash", () => {
  it("меняется после правки tracked и untracked файла", async () => {
    const repo = setupRepo();
    const clean = await diffHash(repo);
    writeFileSync(join(repo, "README.md"), "changed\n");
    const tracked = await diffHash(repo);
    writeFileSync(join(repo, "new.txt"), "fresh\n");
    const untracked = await diffHash(repo);
    assert.notEqual(clean, tracked);
    assert.notEqual(tracked, untracked);
    assert.equal(await diffHash(repo), untracked);
  });
});

describe("parkFailedChanges", () => {
  it("прячет untracked в stash и возвращает на фазу", async () => {
    const repo = setupRepo();
    writeFileSync(join(repo, "agent-change.txt"), "work\n");
    const sha = await parkFailedChanges(11, "demo-feature-phase-2", repo);
    assert.ok(sha);
    assert.equal(git(repo, ["status", "--porcelain"]).trim(), "");
    assert.equal(git(repo, ["branch", "--show-current"]).trim(), "demo-feature-phase-2");
    assert.match(git(repo, ["stash", "list"]), /ralph failed #11/);
    git(repo, ["stash", "apply", sha as string]);
    assert.match(git(repo, ["status", "--porcelain"]), /agent-change.txt/);
  });
});
