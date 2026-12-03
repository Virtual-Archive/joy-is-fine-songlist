import { createHash } from "node:crypto";
import { decodeBase64Utf8, encodeUtf8Base64 } from "../src/github.js";

export const TEST_PASSWORD = "correct horse battery staple";
export const TEST_SIGNING_KEY = "test-signing-key-0123456789-abcdefghij";
export const TEST_TOKEN = "github_pat_test_only_not_real";

export function baseEnv(overrides = {}) {
  return {
    EDITOR_PASSWORD: TEST_PASSWORD,
    GITHUB_TOKEN: TEST_TOKEN,
    SESSION_SIGNING_KEY: TEST_SIGNING_KEY,
    GITHUB_OWNER: "Virtual-Archive",
    GITHUB_REPO: "joy-is-fine-songlist",
    GITHUB_BRANCH: "main",
    GITHUB_FILE_PATH: "data/songs.json",
    ALLOWED_ORIGINS:
      "https://virtual-archive.github.io,http://localhost:8000,http://127.0.0.1:8000",
    SESSION_TTL_SECONDS: "1800",
    GIT_AUTHOR_NAME: "Virtual-Archive",
    GIT_AUTHOR_EMAIL: "virtual-archive@example.invalid",
    GITHUB_TIMEOUT_MS: "1000",
    LOGIN_RATE_LIMITER: rateLimiter(),
    SAVE_RATE_LIMITER: rateLimiter(),
    ...overrides,
  };
}

export function rateLimiter(success = true) {
  return {
    calls: [],
    async limit({ key }) {
      this.calls.push(key);
      return { success };
    },
  };
}

function sha1(text) {
  return createHash("sha1").update(text, "utf8").digest("hex");
}

export const SAMPLE_SONGS = [
  { id: 1, title: "爱爱爱", artist: "方大同" },
  { id: 2, title: "苏丽珍", artist: "方大同" },
  { id: 3, title: "Goodbye Melody Rose", artist: "方大同" },
];

export class MockGitHub {
  constructor(songs = SAMPLE_SONGS) {
    this.content = `${JSON.stringify(songs, null, 2)}\n`;
    this.sha = sha1(this.content);
    this.putStatus = null;
    this.putBody = null;
    this.requests = [];
    this.onPut = null;
    this.failPutNetwork = false;
  }

  updateRemote(songs) {
    this.content = `${JSON.stringify(songs, null, 2)}\n`;
    this.sha = sha1(this.content);
  }

  async fetchImpl(url, init = {}) {
    const method = (init.method || "GET").toUpperCase();
    this.requests.push({ url: String(url), method, headers: init.headers });
    const parsed = new URL(url);

    if (method === "GET") {
      if (this.putStatus === 404) {
        return jsonResponse(404, { message: "Not Found" });
      }
      return jsonResponse(200, {
        type: "file",
        encoding: "base64",
        content: encodeUtf8Base64(this.content),
        sha: this.sha,
        path: "data/songs.json",
      });
    }

    if (method === "PUT") {
      if (this.failPutNetwork) {
        const error = new TypeError("fetch failed");
        if (this.onPut) this.onPut(this);
        throw error;
      }
      if (this.putStatus) {
        const headers = {};
        if (this.putStatus === 429) headers["Retry-After"] = "30";
        if (this.putStatus === 403) headers["x-ratelimit-remaining"] = "0";
        return jsonResponse(this.putStatus, { message: "mock GitHub error" }, headers);
      }
      this.putBody = JSON.parse(init.body);
      if (this.putBody.sha !== this.sha) {
        return jsonResponse(409, { message: "sha does not match" });
      }
      this.content = decodeBase64Utf8(this.putBody.content);
      this.sha = sha1(this.content);
      return jsonResponse(200, {
        content: { sha: this.sha },
        commit: {
          sha: "c".repeat(40),
          html_url: "https://github.com/Virtual-Archive/joy-is-fine-songlist/commit/mock",
        },
      });
    }

    return jsonResponse(405, { message: "Method Not Allowed" });
  }
}

export function jsonResponse(status, data, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export async function callWorker(handler, path, options = {}) {
  const {
    method = "GET",
    body,
    token,
    origin,
    headers: extraHeaders = {},
    env,
    fetchImpl,
  } = options;

  const headers = { ...extraHeaders };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload = body;
  if (body !== undefined && typeof body !== "string") {
    headers["Content-Type"] = headers["Content-Type"] || "application/json";
    payload = JSON.stringify(body);
  }
  if (method === "PUT" || method === "POST") {
    headers["Content-Type"] = headers["Content-Type"] || "application/json";
  }

  const request = new Request(`http://worker.test${path}`, {
    method,
    headers,
    ...(payload !== undefined ? { body: payload } : {}),
  });

  return handler(request, env, {}, { fetchImpl });
}

export async function login(handler, env, fetchImpl, password = TEST_PASSWORD) {
  const response = await callWorker(handler, "/api/login", {
    method: "POST",
    body: { password },
    env,
    fetchImpl,
  });
  const data = await response.json();
  return { response, data, token: data.token };
}
