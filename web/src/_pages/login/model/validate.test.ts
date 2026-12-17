import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateLoginForm } from "./validate.ts";

describe("validateLoginForm", () => {
  it("requires email and password", () => {
    const errors = validateLoginForm({ email: "", password: "" });
    assert.ok(errors.email);
    assert.ok(errors.password);
  });

  it("accepts valid credentials shape", () => {
    const errors = validateLoginForm({
      email: "alice@example.com",
      password: "password1",
    });
    assert.deepEqual(errors, {});
  });
});
