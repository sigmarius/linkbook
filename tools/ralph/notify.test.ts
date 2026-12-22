import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { notifyRunFinished, runFinishedNotice } from "./notify.ts";

describe("runFinishedNotice", () => {
  it("собирает заголовок и причину остановки", () => {
    const notice = runFinishedNotice({
      phase: "1",
      stopReason: "задачи кончились",
      summaryPath: "D:/trainings/linkbook/.ralph/runs/x/summary.md",
    });
    assert.equal(notice.title, "Ralph: фаза 1 остановилась");
    assert.match(notice.body, /задачи кончились/);
    assert.match(notice.body, /summary\.md/);
  });
});

describe("notifyRunFinished", () => {
  it("при RALPH_NOTIFY=0 ничего не запускает", async () => {
    const prev = process.env.RALPH_NOTIFY;
    process.env.RALPH_NOTIFY = "0";
    try {
      await notifyRunFinished({ phase: "1", stopReason: "задачи кончились", summaryPath: "summary.md" });
    } finally {
      if (prev === undefined) delete process.env.RALPH_NOTIFY;
      else process.env.RALPH_NOTIFY = prev;
    }
  });
});
