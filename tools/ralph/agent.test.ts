import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inspectAgentEvents } from "./agent.ts";

describe("inspectAgentEvents", () => {
  it("берет последний текстовый блок, а не всю сессию", () => {
    const events = [
      JSON.stringify({ type: "text", data: "Сначала тесты на GET `/api/links/{id}`." }),
      JSON.stringify({ type: "tool_call", title: "read_file" }),
      JSON.stringify({ type: "text", data: "{\"status\":\"done\",\"summary\":\"готово\",\"commit_message\":\"feat: x\"}" }),
      JSON.stringify({ type: "end", stopReason: "end_turn" }),
    ].join("\n");
    const inspected = inspectAgentEvents(events);
    assert.equal(inspected.stopReason, "end_turn");
    assert.equal(inspected.text, "{\"status\":\"done\",\"summary\":\"готово\",\"commit_message\":\"feat: x\"}");
  });
});
