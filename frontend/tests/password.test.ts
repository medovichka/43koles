import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPassword, isPasswordAcceptable } from "../src/shared/lib/password.ts";

test("слабые пароли отклоняются с понятной причиной", () => {
  for (const pw of ["short1", "password123", "qwertyuiop", "aaaaaaaaaaaa", "Пароль123"]) assert.ok(!isPasswordAcceptable(pw), pw);
  assert.ok(checkPassword("short1").problems.some((p) => p.includes("Минимум 10")));
  assert.ok(checkPassword("ivanov.ivan1!", { email: "ivanov.ivan1@mail.ru" }).problems.some((p) => p.includes("e-mail")));
  assert.ok(checkPassword("МойИванов2026!", { names: ["Иванов"] }).problems.some((p) => p.includes("имя")));
});

test("оценка надёжности растёт с длиной и разнообразием", () => {
  const s = (p: string) => checkPassword(p).score;
  assert.ok(s("") === 0);
  assert.ok(s("abcdefghij") <= s("Abcdefghij1x"));
  assert.ok(s("Abcdefghij1x") <= s("Velo-Sipед-9271!xyz"));
  assert.equal(s("Velo-Sipед-9271!xyz"), 4);
  assert.ok(isPasswordAcceptable("Velo-Sipед-9271!x"));
  assert.ok(checkPassword("password123").score <= 1);
});
