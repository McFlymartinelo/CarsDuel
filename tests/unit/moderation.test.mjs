import assert from "node:assert/strict";
import { test } from "node:test";
import { suspensionDays, suspensionMessage } from "../../src/lib/moderation.ts";

test("durée de suspension : seules les valeurs proposées passent", () => {
  assert.equal(suspensionDays("7"), 7);
  assert.equal(suspensionDays("illimitee"), null);
  for (const value of ["", "0", "365", "toString", "__proto__"]) assert.equal(suspensionDays(value), undefined);
});

test("message de suspension : date de Paris, motif et contact", () => {
  assert.equal(
    suspensionMessage({ until: "2027-01-01T11:00:00.000Z", reason: "Triche." }, "a@b.fr"),
    "Compte suspendu jusqu'au 1 janvier 2027 à 12:00. Motif : Triche. Pour contester : a@b.fr.",
  );
  assert.equal(suspensionMessage({ until: null, reason: "Triche" }), "Compte suspendu sans limite de durée. Motif : Triche.");
});
