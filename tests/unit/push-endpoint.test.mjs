import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowedPushEndpoint } from "../../src/lib/push-endpoint.ts";

test("endpoint push : accepte un service public HTTPS", () => {
  assert.equal(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"), true);
  assert.equal(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"), true);
});

test("endpoint push : refuse HTTP, localhost et adresses privées", () => {
  assert.equal(isAllowedPushEndpoint("http://fcm.googleapis.com/fcm/send/abc"), false);
  assert.equal(isAllowedPushEndpoint("https://localhost/push"), false);
  assert.equal(isAllowedPushEndpoint("https://app.local/push"), false);
  assert.equal(isAllowedPushEndpoint("https://127.0.0.1/push"), false);
  assert.equal(isAllowedPushEndpoint("https://192.168.1.10/push"), false);
  assert.equal(isAllowedPushEndpoint("https://[fd00::1]/push"), false);
  assert.equal(isAllowedPushEndpoint("pas une url"), false);
});

test("endpoint push : refuse tout hôte hors des services de navigateur", () => {
  for (const url of [
    "https://localhost./push", "https://127.0.0.1.nip.io/push", "https://localtest.me/push",
    "https://[::ffff:127.0.0.1]/push", "https://db/push", "https://example.com/push",
    "https://fcm.googleapis.com.example.com/x", "https://evilfcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x",
  ]) assert.equal(isAllowedPushEndpoint(url), false, url);
  assert.equal(isAllowedPushEndpoint("https://web.push.apple.com/abc"), true);
  assert.equal(isAllowedPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=abc"), true);
});
