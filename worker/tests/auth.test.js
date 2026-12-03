import test from "node:test";
import assert from "node:assert/strict";
import { SignJWT } from "jose";

import {
  AUDIENCE,
  AuthError,
  ISSUER,
  SCOPE,
  extractBearer,
  issueSession,
  verifyPassword,
  verifySession,
} from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import { TEST_PASSWORD, TEST_SIGNING_KEY, baseEnv } from "./helpers.js";

const config = loadConfig(baseEnv());

test("password comparison accepts the correct password", async () => {
  assert.equal(await verifyPassword(TEST_PASSWORD, TEST_PASSWORD), true);
});

test("password comparison rejects wrong and empty passwords", async () => {
  assert.equal(await verifyPassword("wrong password", TEST_PASSWORD), false);
  assert.equal(await verifyPassword("", TEST_PASSWORD), false);
});

test("issued session is valid and has the expected claims", async () => {
  const token = await issueSession(config);
  const payload = await verifySession(token, config);
  assert.equal(payload.iss, ISSUER);
  assert.equal(payload.aud, AUDIENCE);
  assert.equal(payload.sub, "editor");
  assert.equal(payload.scope, SCOPE);
  assert.ok(payload.exp > payload.iat);
});

test("expired token is rejected with token_expired", async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject("editor")
    .setIssuedAt(now - 100)
    .setExpirationTime(now - 10)
    .sign(new TextEncoder().encode(TEST_SIGNING_KEY));

  await assert.rejects(
    () => verifySession(token, config),
    (error) => error instanceof AuthError && error.code === "token_expired",
  );
});

test("token signed with another key is rejected", async () => {
  const other = await issueSession({ ...config, signingKey: "y".repeat(40) });
  await assert.rejects(
    () => verifySession(other, config),
    (error) => error instanceof AuthError && error.code === "unauthorized",
  );
});

test("token without the editor scope is rejected", async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ scope: "songs:read" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject("editor")
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(new TextEncoder().encode(TEST_SIGNING_KEY));

  await assert.rejects(
    () => verifySession(token, config),
    (error) =>
      error instanceof AuthError &&
      error.code === "forbidden" &&
      error.status === 403,
  );
});

test("token with the wrong audience is rejected", async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(ISSUER)
    .setAudience("some-other-service")
    .setSubject("editor")
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(new TextEncoder().encode(TEST_SIGNING_KEY));

  await assert.rejects(
    () => verifySession(token, config),
    (error) => error instanceof AuthError && error.code === "unauthorized",
  );
});

test("Bearer extraction is strict", () => {
  const request = new Request("http://worker.test/", {
    headers: { Authorization: "Bearer aaa.bbb.ccc" },
  });
  assert.equal(extractBearer(request), "aaa.bbb.ccc");

  const missing = new Request("http://worker.test/");
  assert.equal(extractBearer(missing), null);

  const malformed = new Request("http://worker.test/", {
    headers: { Authorization: "Basic abc" },
  });
  assert.equal(extractBearer(malformed), null);
});
