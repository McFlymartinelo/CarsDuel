import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIONS_PER_MINUTE, allowAction } from "../../src/lib/action-throttle.ts";
import { readOtpToken, signOtpToken } from "../../src/lib/otp-token.ts";
import { checkProductionConfig } from "../../src/lib/startup-checks.ts";
import { validateUsername } from "../../src/lib/validation.ts";

const GOOD = {
  DATABASE_URL: "postgres://localhost/x",
  TRUSTED_PROXY_COUNT: "1",
  AUTH_OTP_PEPPER: "p".repeat(40),
  AUTH_OTP_JWT_SECRET: "j".repeat(40),
};

test("démarrage : une configuration complète passe, sans proxy déclaré elle est refusée", () => {
  assert.deepEqual(checkProductionConfig(GOOD).errors, []);
  for (const value of [undefined, "", "0", "abc"]) {
    const { errors } = checkProductionConfig({ ...GOOD, TRUSTED_PROXY_COUNT: value });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /TRUSTED_PROXY_COUNT/);
  }
  assert.equal(checkProductionConfig({}).errors.length, 4);
});

test("pseudos réservés refusés, pseudos ordinaires acceptés", () => {
  for (const name of ["admin", "_Admin_", "ADMIN1", "Moderateur", "support", "CarsDuel_Officiel"]) {
    assert.equal(validateUsername(name), "Ce pseudo est réservé.", name);
  }
  for (const name of ["Alex", "adminton", "modena", "SupportersFC"]) assert.equal(validateUsername(name), null, name);
});

test("frein anti-robot : par joueur, sur une minute glissante", () => {
  for (let i = 0; i < ACTIONS_PER_MINUTE; i++) assert.equal(allowAction("a", 1_000), true);
  assert.equal(allowAction("a", 2_000), false);
  assert.equal(allowAction("b", 2_000), true);
  assert.equal(allowAction("a", 62_000), true);
});

test("jeton OTP : la réinitialisation est un usage distinct", () => {
  const parsed = readOtpToken(signOtpToken("u1", "reset"));
  assert.deepEqual(parsed, { ok: true, userId: "u1", otpPurpose: "reset" });
});
