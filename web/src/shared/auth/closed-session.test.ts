import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PASSWORD_CHANGED_LOGIN_NOTICE,
  SESSION_EXPIRED_LOGIN_NOTICE,
  closedScreenLostSessionPath,
  loginPathAfterPasswordChange,
  loginPathForAuthFailure,
  shouldShowPasswordChangedNotice,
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

describe("shouldShowPasswordChangedNotice", () => {
  it("shows the password-changed notice only for that reason", () => {
    assert.equal(shouldShowPasswordChangedNotice("password_changed"), true);
    assert.equal(shouldShowPasswordChangedNotice("session_expired"), false);
    assert.equal(shouldShowPasswordChangedNotice(undefined), false);
    assert.equal(
      PASSWORD_CHANGED_LOGIN_NOTICE,
      "Пароль изменен, войди с новым паролем",
    );
    assert.equal(
      loginPathAfterPasswordChange(),
      "/login?reason=password_changed",
    );
  });
});

describe("closedScreenLostSessionPath", () => {
  it("sends explicit logout from a closed screen to guest home", () => {
    assert.equal(
      closedScreenLostSessionPath({
        passwordChangeRedirectPending: false,
        logoutRedirectPending: true,
        lastAuthFailureCode: null,
      }),
      "/",
    );
  });

  it("keeps the password-changed login notice after a successful change", () => {
    assert.equal(
      closedScreenLostSessionPath({
        passwordChangeRedirectPending: true,
        logoutRedirectPending: false,
        lastAuthFailureCode: null,
      }),
      "/login?reason=password_changed",
    );
  });

  it("sends a guest without a secret to login without the expired reason", () => {
    assert.equal(
      closedScreenLostSessionPath({
        passwordChangeRedirectPending: false,
        logoutRedirectPending: false,
        lastAuthFailureCode: "unauthorized",
      }),
      "/login",
    );
    assert.equal(
      closedScreenLostSessionPath({
        passwordChangeRedirectPending: false,
        logoutRedirectPending: false,
        lastAuthFailureCode: null,
      }),
      "/login",
    );
  });

  it("keeps the expired-session login notice after session_expired", () => {
    assert.equal(
      closedScreenLostSessionPath({
        passwordChangeRedirectPending: false,
        logoutRedirectPending: false,
        lastAuthFailureCode: "session_expired",
      }),
      "/login?reason=session_expired",
    );
  });
});
