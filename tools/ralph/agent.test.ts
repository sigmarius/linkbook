import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { grokArgs, inspectAgentEvents, readSessionId, sandboxProfile } from "./agent.ts";

describe("inspectAgentEvents", () => {
  it("берет последний текстовый блок, а не всю сессию", () => {
    const events = [
      JSON.stringify({ type: "text", data: "Сначала тесты на GET `/api/links/{id}`." }),
      JSON.stringify({ type: "tool_call", title: "read_file" }),
      JSON.stringify({ type: "text", data: "{\"status\":\"done\",\"summary\":\"готово\",\"commit_message\":\"feat: x\"}" }),
      JSON.stringify({ type: "end", stopReason: "end_turn", sessionId: "sess-1" }),
    ].join("\n");
    const inspected = inspectAgentEvents(events);
    assert.equal(inspected.stopReason, "end_turn");
    assert.equal(inspected.sessionId, "sess-1");
    assert.equal(inspected.text, "{\"status\":\"done\",\"summary\":\"готово\",\"commit_message\":\"feat: x\"}");
  });
});

describe("readSessionId", () => {
  it("читает sessionId из события end", () => {
    const dir = mkdtempSync(join(tmpdir(), "ralph-agent-"));
    const file = join(dir, "events-1.jsonl");
    writeFileSync(file, `${JSON.stringify({ type: "end", stopReason: "end_turn", sessionId: "abc-123" })}\n`);
    assert.equal(readSessionId(file), "abc-123");
  });

  it("без sessionId возвращает undefined", () => {
    const dir = mkdtempSync(join(tmpdir(), "ralph-agent-"));
    const file = join(dir, "events-1.jsonl");
    writeFileSync(file, `${JSON.stringify({ type: "end", stopReason: "end_turn" })}\n`);
    assert.equal(readSessionId(file), undefined);
  });
});

describe("grokArgs", () => {
  it("без sessionId собирает обычный запуск", () => {
    const args = grokArgs({ promptPath: "prompt-1.md", cwd: "/repo", cache: "/tmp/gocache" });
    assert.equal(args.includes("--resume"), false);
    assert.deepEqual(args.slice(0, 4), ["--prompt-file", "prompt-1.md", "--sandbox", sandboxProfile()]);
    assert.ok(args.includes("--always-approve"));
    assert.ok(args.includes("--add-dir"));
    assert.ok(args.includes("/tmp/gocache"));
  });

  it("с sessionId добавляет --resume и повторяет sandbox", () => {
    const args = grokArgs({
      promptPath: "prompt-2.md",
      cwd: "/repo",
      cache: null,
      sessionId: "abc-123",
    });
    const resumeAt = args.indexOf("--resume");
    assert.ok(resumeAt > 0);
    assert.equal(args[resumeAt + 1], "abc-123");
    assert.equal(args[args.indexOf("--sandbox") + 1], sandboxProfile());
    assert.equal(args.includes("--session-id"), false);
    assert.equal(args.includes("--continue"), false);
  });

  it("на Windows ставит sandbox off, иначе профиль ralph", () => {
    assert.equal(sandboxProfile(), process.platform === "win32" ? "off" : "ralph");
    const args = grokArgs({ promptPath: "prompt-1.md", cwd: "/repo", cache: null, sessionId: "sess" });
    assert.equal(args[args.indexOf("--sandbox") + 1], process.platform === "win32" ? "off" : "ralph");
  });
});
