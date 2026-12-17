import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateRegisterForm } from "./validate.ts";

describe("validateRegisterForm", () => {
  it("rejects empty email and short password", () => {
    const errors = validateRegisterForm({
      email: "",
      password: "short",
      passwordConfirm: "",
    });

    assert.equal(errors.email, "Укажи корректный email");
    assert.equal(errors.password, "Пароль не короче 8 символов");
    assert.equal(errors.passwordConfirm, "Повтори пароль");
  });

  it("rejects email without @ or with spaces", () => {
    assert.equal(
      validateRegisterForm({
        email: "not-an-email",
        password: "password1",
        passwordConfirm: "password1",
      }).email,
      "Укажи корректный email",
    );
    assert.equal(
      validateRegisterForm({
        email: "a @b.com",
        password: "password1",
        passwordConfirm: "password1",
      }).email,
      "Укажи корректный email",
    );
  });

  it("rejects password longer than 72 characters", () => {
    const password = "a".repeat(73);
    const errors = validateRegisterForm({
      email: "user@example.com",
      password,
      passwordConfirm: password,
    });

    assert.equal(errors.password, "Пароль не длиннее 72 символов");
  });

  it("rejects mismatched password confirmation", () => {
    const errors = validateRegisterForm({
      email: "user@example.com",
      password: "password1",
      passwordConfirm: "password2",
    });

    assert.equal(errors.passwordConfirm, "Пароли не совпадают");
  });

  it("accepts valid matching values including spaces in password", () => {
    const errors = validateRegisterForm({
      email: " user@example.com ",
      password: "pass word",
      passwordConfirm: "pass word",
    });

    assert.deepEqual(errors, {});
  });
});
