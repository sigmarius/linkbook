import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validatePasswordChangeForm } from "./validate.ts";

describe("validatePasswordChangeForm", () => {
  it("requires the current password", () => {
    const errors = validatePasswordChangeForm({
      currentPassword: "",
      newPassword: "password2",
      newPasswordConfirm: "password2",
    });

    assert.equal(errors.currentPassword, "Укажи текущий пароль");
  });

  it("rejects a new password outside 8-72 characters", () => {
    assert.equal(
      validatePasswordChangeForm({
        currentPassword: "password1",
        newPassword: "short",
        newPasswordConfirm: "short",
      }).newPassword,
      "Пароль не короче 8 символов",
    );
    const longPassword = "a".repeat(73);
    assert.equal(
      validatePasswordChangeForm({
        currentPassword: "password1",
        newPassword: longPassword,
        newPasswordConfirm: longPassword,
      }).newPassword,
      "Пароль не длиннее 72 символов",
    );
  });

  it("rejects a mismatched confirmation", () => {
    const errors = validatePasswordChangeForm({
      currentPassword: "password1",
      newPassword: "password2",
      newPasswordConfirm: "password3",
    });

    assert.equal(errors.newPasswordConfirm, "Пароли не совпадают");
  });

  it("accepts a matching new password of registration length", () => {
    const errors = validatePasswordChangeForm({
      currentPassword: "password1",
      newPassword: "password2",
      newPasswordConfirm: "password2",
    });

    assert.deepEqual(errors, {});
  });
});
