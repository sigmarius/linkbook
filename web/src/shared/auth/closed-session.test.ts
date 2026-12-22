import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SESSION_EXPIRED_LOGIN_NOTICE,
  loginPathForAuthFailure,
  shouldShowSessionExpiredNotice,
} from "./closed-session.ts";

describe("loginPathForAuthFailure", () => {
  it("sends session_expired to login with the expired reason", () => {
    assert.equal(
      loginPathForAuthFailure("session_expired"),
      "/login?reason=session_expired",
    );
  });

  it("sends a guest without a secret to login without the expired reason", () => {
    assert.equal(loginPathForAuthFailure("unauthorized"), "/login");
    assert.equal(loginPathForAuthFailure(null), "/login");
    assert.equal(loginPathForAuthFailure(undefined), "/login");
  });
});

describe("shouldShowSessionExpiredNotice", () => {
  it("shows the expired notice only for the session_expired reason", () => {
    assert.equal(shouldShowSessionExpiredNotice("session_expired"), true);
    assert.equal(shouldShowSessionExpiredNotice("unauthorized"), false);
    assert.equal(shouldShowSessionExpiredNotice(undefined), false);
    assert.equal(SESSION_EXPIRED_LOGIN_NOTICE, "Сессия истекла, войди снова");
  });
});
