import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldContinueListPoll } from "./list-poll.ts";

describe("shouldContinueListPoll", () => {
  it("keeps polling while the owner has processing cards", () => {
    assert.equal(
      shouldContinueListPoll({
        ownerHasProcessing: true,
        ownerHasPendingSummary: false,
        visibleCards: [{ status: "ready", summary_status: "none" }],
      }),
      true,
    );
  });

  it("keeps polling while the owner has a pending summary off the current page", () => {
    assert.equal(
      shouldContinueListPoll({
        ownerHasProcessing: false,
        ownerHasPendingSummary: true,
        visibleCards: [{ status: "error", summary_status: "none" }],
      }),
      true,
    );
  });

  it("keeps polling a visible ready card while its summary is pending", () => {
    assert.equal(
      shouldContinueListPoll({
        ownerHasProcessing: false,
        ownerHasPendingSummary: false,
        visibleCards: [{ status: "ready", summary_status: "pending" }],
      }),
      true,
    );
  });

  it("stops when extraction and summaries are no longer in flight", () => {
    assert.equal(
      shouldContinueListPoll({
        ownerHasProcessing: false,
        ownerHasPendingSummary: false,
        visibleCards: [
          { status: "ready", summary_status: "ready" },
          { status: "ready", summary_status: "error" },
          { status: "ready", summary_status: "none" },
        ],
      }),
      false,
    );
  });
});
