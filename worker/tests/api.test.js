import test from "node:test";
import assert from "node:assert/strict";
import { SignJWT } from "jose";

import { handleRequest } from "../src/index.js";
import { AUDIENCE, ISSUER, SCOPE } from "../src/auth.js";
import {
  SAMPLE_SONGS,
  TEST_PASSWORD,
  TEST_SIGNING_KEY,
  MockGitHub,
  baseEnv,
  callWorker,
  login,
  rateLimiter,
} from "./helpers.js";

function setup(overrides = {}) {
  const mock = new MockGitHub();
  const env = baseEnv(overrides);
  return { mock, env };
}

async function putSongs(env, mock, token, songs, expectedSha, extra = {}) {
  return callWorker(handleRequest, "/api/editor/songs", {
    method: "PUT",
    token,
    env,
    fetchImpl: mock.fetchImpl.bind(mock),
    body: { expectedSha, songs },
    ...extra,
  });
}

test("GET /api/health works without configuration", async () => {
  const response = await callWorker(handleRequest, "/api/health", {
    env: {},
    fetchImpl: async () => {
      throw new Error("must not be called");
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

test("GET /api/health rejects other methods", async () => {
  const response = await callWorker(handleRequest, "/api/health", {
    method: "POST",
    env: {},
  });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET");
});

test("login returns a session token and no-store headers", async () => {
  const { env, mock } = setup();
  const { response, data } = await login(
    handleRequest,
    env,
    mock.fetchImpl.bind(mock),
  );
  assert.equal(response.status, 200);
  assert.equal(data.success, true);
  assert.equal(typeof data.token, "string");
  assert.equal(data.expiresIn, 1800);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
});

test("login rejects wrong and empty passwords with a generic error", async () => {
  const { env, mock } = setup();
  for (const password of ["wrong password", ""]) {
    const { response, data } = await login(
      handleRequest,
      env,
      mock.fetchImpl.bind(mock),
      password,
    );
    assert.equal(response.status, 401);
    assert.equal(data.success, false);
    assert.equal(data.error.code, "invalid_credentials");
    assert.equal(data.error.message, "密码错误。");
    if (password !== "") {
      assert.ok(!JSON.stringify(data).includes(password));
    }
  }
});

test("login is rate limited", async () => {
  const { env, mock } = setup({ LOGIN_RATE_LIMITER: rateLimiter(false) });
  const { response, data } = await login(
    handleRequest,
    env,
    mock.fetchImpl.bind(mock),
  );
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "60");
  assert.equal(data.error.code, "rate_limited");
});

test("login body size, JSON and content type errors are rejected", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);

  const tooLarge = await callWorker(handleRequest, "/api/login", {
    method: "POST",
    env,
    fetchImpl,
    body: { password: "x".repeat(5000) },
  });
  assert.equal(tooLarge.status, 413);

  const badJson = await callWorker(handleRequest, "/api/login", {
    method: "POST",
    env,
    fetchImpl,
    body: "{",
    headers: { "Content-Type": "application/json" },
  });
  assert.equal(badJson.status, 400);

  const badType = await callWorker(handleRequest, "/api/login", {
    method: "POST",
    env,
    fetchImpl,
    body: "password=x",
    headers: { "Content-Type": "text/plain" },
  });
  assert.equal(badType.status, 415);
});

test("GET songs requires a valid session", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);

  const missing = await callWorker(handleRequest, "/api/editor/songs", {
    env,
    fetchImpl,
  });
  assert.equal(missing.status, 401);

  const invalid = await callWorker(handleRequest, "/api/editor/songs", {
    env,
    fetchImpl,
    token: "aaa.bbb.ccc",
  });
  assert.equal(invalid.status, 401);

  const now = Math.floor(Date.now() / 1000);
  const expired = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject("editor")
    .setIssuedAt(now - 100)
    .setExpirationTime(now - 10)
    .sign(new TextEncoder().encode(TEST_SIGNING_KEY));
  const expiredResponse = await callWorker(handleRequest, "/api/editor/songs", {
    env,
    fetchImpl,
    token: expired,
  });
  assert.equal(expiredResponse.status, 401);
  assert.equal((await expiredResponse.json()).error.code, "token_expired");
});

test("GET songs returns the current file and SHA", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);

  const response = await callWorker(handleRequest, "/api/editor/songs", {
    env,
    fetchImpl,
    token,
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.success, true);
  assert.equal(data.sha, mock.sha);
  assert.equal(data.branch, "main");
  assert.deepEqual(data.songs, SAMPLE_SONGS);
});

test("PUT songs commits UTF-8 JSON with the expected SHA and identity", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);

  const updated = [
    ...SAMPLE_SONGS,
    { id: 4, title: "爱在", artist: "方大同" },
    { id: 5, title: "怪天气", artist: "YELLOW 黄宣、9m88" },
  ];
  const response = await putSongs(env, mock, token, updated, mock.sha);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.success, true);
  assert.equal(data.commitSha, "c".repeat(40));
  assert.match(data.commitUrl, /github\.com/);
  assert.equal(data.contentSha, mock.sha);
  assert.equal(data.recovered, false);
  assert.match(mock.content, /爱在/);
  assert.match(mock.content, /9m88/);
  assert.equal(mock.putBody.author.name, "Virtual-Archive");
  assert.equal(mock.putBody.author.email, "virtual-archive@example.invalid");
  assert.equal(mock.putBody.committer.name, "Virtual-Archive");
  assert.match(mock.putBody.message, /Update song list/);
  assert.equal(mock.requests.at(-1).headers["X-GitHub-Api-Version"], "2026-03-10");
  assert.equal(mock.requests.at(-1).headers.Authorization, `Bearer ${env.GITHUB_TOKEN}`);
});

test("PUT songs returns 409 when the remote SHA changed", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);

  mock.updateRemote([{ id: 1, title: "Remote change", artist: "Someone" }]);
  const response = await putSongs(env, mock, token, SAMPLE_SONGS, "a".repeat(40));
  assert.equal(response.status, 409);
  const data = await response.json();
  assert.equal(data.error.code, "conflict");
  assert.ok(!JSON.stringify(data).includes("mock GitHub error"));
});

test("PUT songs rejects invalid data with details", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);

  const response = await putSongs(
    env,
    mock,
    token,
    [{ id: 1, title: "", artist: "A" }, { id: 1, title: "B", artist: "C" }],
    mock.sha,
  );
  assert.equal(response.status, 422);
  const data = await response.json();
  assert.equal(data.error.code, "validation_failed");
  assert.ok(Array.isArray(data.error.details));
  assert.ok(data.error.details.length > 0);
  assert.equal(mock.content, `${JSON.stringify(SAMPLE_SONGS, null, 2)}\n`);
});

test("PUT songs rejects invalid SHA and oversized bodies", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);

  const badSha = await putSongs(env, mock, token, SAMPLE_SONGS, "not-a-sha");
  assert.equal(badSha.status, 400);

  const oversized = await callWorker(handleRequest, "/api/editor/songs", {
    method: "PUT",
    token,
    env,
    fetchImpl,
    body: { expectedSha: mock.sha, songs: "x".repeat(300 * 1024) },
  });
  assert.equal(oversized.status, 413);
});

test("PUT songs is rate limited and fails closed without a limiter", async () => {
  const { env, mock } = setup({ SAVE_RATE_LIMITER: rateLimiter(false) });
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);

  const limited = await putSongs(env, mock, token, SAMPLE_SONGS, mock.sha);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");

  const missingEnv = { ...env, SAVE_RATE_LIMITER: undefined };
  const unavailable = await putSongs(
    missingEnv,
    mock,
    token,
    SAMPLE_SONGS,
    mock.sha,
  );
  assert.equal(unavailable.status, 503);
});

test("CORS only allows exact configured origins", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const allowedOrigin = "https://virtual-archive.github.io";

  const allowed = await callWorker(handleRequest, "/api/health", {
    env,
    fetchImpl,
    origin: allowedOrigin,
  });
  assert.equal(allowed.status, 200);

  const allowedLogin = await callWorker(handleRequest, "/api/login", {
    method: "POST",
    env,
    fetchImpl,
    origin: allowedOrigin,
    body: { password: TEST_PASSWORD },
  });
  assert.equal(allowedLogin.status, 200);
  assert.equal(
    allowedLogin.headers.get("Access-Control-Allow-Origin"),
    allowedOrigin,
  );
  assert.equal(allowedLogin.headers.get("Vary"), "Origin");

  const denied = await callWorker(handleRequest, "/api/login", {
    method: "POST",
    env,
    fetchImpl,
    origin: "https://evil.example",
    body: { password: TEST_PASSWORD },
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);

  const preflight = await callWorker(handleRequest, "/api/editor/songs", {
    method: "OPTIONS",
    env,
    fetchImpl,
    origin: allowedOrigin,
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
  assert.match(
    preflight.headers.get("Access-Control-Allow-Methods"),
    /PUT/,
  );
  assert.equal(preflight.headers.get("Access-Control-Allow-Credentials"), null);

  const deniedPreflight = await callWorker(handleRequest, "/api/editor/songs", {
    method: "OPTIONS",
    env,
    fetchImpl,
    origin: "https://evil.example",
  });
  assert.equal(deniedPreflight.status, 403);
  assert.equal(deniedPreflight.headers.get("Access-Control-Allow-Origin"), null);

  const unknownPreflight = await callWorker(handleRequest, "/api/unknown", {
    method: "OPTIONS",
    env,
    fetchImpl,
    origin: allowedOrigin,
  });
  assert.equal(unknownPreflight.status, 404);
});

test("unknown routes and methods return JSON errors", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);

  const notFound = await callWorker(handleRequest, "/api/nope", {
    env,
    fetchImpl,
  });
  assert.equal(notFound.status, 404);
  assert.equal(notFound.headers.get("Content-Type"), "application/json; charset=utf-8");

  const wrongMethod = await callWorker(handleRequest, "/api/login", {
    env,
    fetchImpl,
  });
  assert.equal(wrongMethod.status, 405);
  assert.match(wrongMethod.headers.get("Allow"), /POST/);

  const wrongEditorMethod = await callWorker(handleRequest, "/api/editor/songs", {
    method: "DELETE",
    env,
    fetchImpl,
  });
  assert.equal(wrongEditorMethod.status, 405);
  assert.match(wrongEditorMethod.headers.get("Allow"), /GET/);
});

test("GitHub errors are mapped without leaking details", async () => {
  const cases = [
    { status: 401, expected: 502 },
    { status: 403, expected: 503 },
    { status: 404, expected: 502 },
    { status: 422, expected: 502 },
    { status: 429, expected: 503 },
    { status: 500, expected: 503 },
  ];

  for (const { status, expected } of cases) {
    const { env, mock } = setup();
    const fetchImpl = mock.fetchImpl.bind(mock);
    const { token } = await login(handleRequest, env, fetchImpl);
    mock.putStatus = status;
    const response = await putSongs(env, mock, token, SAMPLE_SONGS, mock.sha);
    assert.equal(response.status, expected, `GitHub ${status}`);
    const data = await response.json();
    assert.equal(data.success, false);
    assert.ok(!JSON.stringify(data).includes(env.GITHUB_TOKEN));
    assert.ok(!JSON.stringify(data).includes("mock GitHub error"));
    if (status === 429) {
      assert.equal(response.headers.get("Retry-After"), "30");
    }
  }
});

test("GitHub 422 with SHA mismatch becomes a conflict", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);
  mock.putStatus = 422;
  mock.fetchImpl = async (url, init) => {
    if ((init.method || "GET").toUpperCase() === "PUT") {
      return new Response(JSON.stringify({ message: "sha does not match" }), {
        status: 422,
        headers: { "content-type": "application/json" },
      });
    }
    return MockGitHub.prototype.fetchImpl.call(mock, url, init);
  };
  const response = await putSongs(env, mock, token, SAMPLE_SONGS, mock.sha);
  assert.equal(response.status, 409);
});

test("ambiguous network failure is recovered when the remote matches", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);
  const updated = [...SAMPLE_SONGS, { id: 9, title: "新增", artist: "方大同" }];
  mock.failPutNetwork = true;
  mock.onPut = (instance) => {
    instance.updateRemote(updated);
    instance.failPutNetwork = false;
  };

  const response = await putSongs(env, mock, token, updated, mock.sha);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.recovered, true);
  assert.equal(data.commitSha, null);
  assert.equal(data.contentSha, mock.sha);
});

test("network failure without a matching remote write returns 503", async () => {
  const { env, mock } = setup();
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);
  mock.failPutNetwork = true;

  const response = await putSongs(env, mock, token, SAMPLE_SONGS, mock.sha);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "github_unreachable");
});

test("missing secrets fail closed but health still works", async () => {
  const env = baseEnv();
  delete env.GITHUB_TOKEN;
  const response = await callWorker(handleRequest, "/api/login", {
    method: "POST",
    env,
    fetchImpl: async () => {
      throw new Error("must not be called");
    },
    body: { password: TEST_PASSWORD },
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "service_unconfigured");

  const health = await callWorker(handleRequest, "/api/health", { env: {} });
  assert.equal(health.status, 200);
});

test("remote invalid song data is rejected", async () => {
  const { env, mock } = setup();
  mock.updateRemote([{ id: 1, title: "", artist: "A" }]);
  const fetchImpl = mock.fetchImpl.bind(mock);
  const { token } = await login(handleRequest, env, fetchImpl);

  const response = await callWorker(handleRequest, "/api/editor/songs", {
    env,
    fetchImpl,
    token,
  });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "remote_invalid");
});
