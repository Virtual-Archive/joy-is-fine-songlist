import { loadConfig, ConfigError } from "./config.js";
import {
  AuthError,
  extractBearer,
  issueSession,
  verifyPassword,
  verifySession,
} from "./auth.js";
import {
  GitHubError,
  getSongsFile,
  putSongsFile,
} from "./github.js";
import {
  MAX_BODY_BYTES,
  MAX_LOGIN_BODY_BYTES,
  validateSongs,
} from "./validation.js";
import { BilibiliError, lookupProfile, parseMid } from "./bilibili.js";
import {
  fail,
  json,
  methodNotAllowed,
  noContent,
  ok,
} from "./responses.js";

const EDITOR_PATH = "/api/editor/songs";
const LOGIN_PATH = "/api/login";
const HEALTH_PATH = "/api/health";
const PROFILE_PATH = "/api/bilibili/profile";

class HttpError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function corsHeaders(origin) {
  return {
    Vary: "Origin",
    ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
  };
}

function addCors(response, origin) {
  for (const [key, value] of Object.entries(corsHeaders(origin))) {
    response.headers.set(key, value);
  }
  return response;
}

function exactConfiguredOrigin(env, origin) {
  if (!origin) return null;
  const values = String(env?.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return values.includes(origin) ? origin : null;
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

async function enforceRateLimit(binding, key) {
  if (!binding || typeof binding.limit !== "function") {
    throw new HttpError(503, "rate_limit_unavailable", "服务暂时不可用。");
  }
  const result = await binding.limit({ key });
  if (!result?.success) {
    throw new HttpError(429, "rate_limited", "请求过于频繁，请稍后再试。", {
      "Retry-After": "60",
    });
  }
}

async function readJsonBody(request, maxBytes) {
  const mediaType = (request.headers.get("Content-Type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (mediaType !== "application/json") {
    throw new HttpError(415, "unsupported_media_type", "请求必须是 JSON。");
  }

  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new HttpError(413, "payload_too_large", "请求体过大。");
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    throw new HttpError(413, "payload_too_large", "请求体过大。");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid_json", "JSON 格式错误。");
  }
}

async function requireSession(request, config) {
  const token = extractBearer(request);
  if (!token) throw new AuthError("unauthorized", "请先登录");
  return verifySession(token, config);
}

async function handleLogin(request, env, config) {
  await enforceRateLimit(env.LOGIN_RATE_LIMITER, `login:${clientIp(request)}`);
  const body = await readJsonBody(request, MAX_LOGIN_BODY_BYTES);

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "invalid_request", "请求格式错误。");
  }

  const password = body.password;
  if (
    typeof password !== "string" ||
    password.length === 0 ||
    password.length > 256
  ) {
    return fail(401, "invalid_credentials", "密码错误。");
  }

  if (!(await verifyPassword(password, config.editorPassword))) {
    return fail(401, "invalid_credentials", "密码错误。");
  }

  const token = await issueSession(config);
  return ok({ token, expiresIn: config.sessionTtl });
}

async function handleGetSongs(request, config, fetchImpl) {
  await requireSession(request, config);
  const file = await getSongsFile(config, fetchImpl);
  const validation = validateSongs(file.songs);
  if (!validation.ok) {
    throw new HttpError(502, "remote_invalid", "远程歌单数据格式异常。");
  }
  return ok({
    songs: validation.songs,
    sha: file.sha,
    branch: config.githubBranch,
    warnings: validation.warnings,
  });
}

async function handlePutSongs(request, env, config, fetchImpl) {
  await requireSession(request, config);
  await enforceRateLimit(env.SAVE_RATE_LIMITER, `save:${clientIp(request)}`);

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "invalid_request", "请求格式错误。");
  }

  const expectedSha = body.expectedSha;
  if (typeof expectedSha !== "string" || !/^[0-9a-f]{40}$/i.test(expectedSha)) {
    throw new HttpError(400, "invalid_sha", "缺少有效的文件版本标识。");
  }

  const validation = validateSongs(body.songs);
  if (!validation.ok) {
    return json(
      {
        success: false,
        error: {
          code: "validation_failed",
          message: "歌单数据校验失败。",
          details: validation.errors,
        },
      },
      422,
    );
  }

  const result = await putSongsFile(
    config,
    validation.songs,
    expectedSha,
    fetchImpl,
  );

  return ok({
    ...result,
    warnings: validation.warnings,
  });
}

function githubMessage(error) {
  switch (error.code) {
    case "conflict":
      return "远程歌单已更新，请重新加载后再保存。";
    case "github_rate_limited":
      return "GitHub 暂时限制了请求，请稍后再试。";
    case "github_unreachable":
    case "github_unavailable":
      return "GitHub 数据服务暂时不可用，请稍后重试。";
    default:
      return "GitHub 数据服务暂时不可用。";
  }
}

async function handleBilibiliProfile(request, config, fetchImpl) {
  const url = new URL(request.url);
  const mid = parseMid(url.searchParams.get("mid"));
  if (!mid) {
    throw new HttpError(400, "invalid_mid", "缺少有效的用户标识。");
  }
  const profile = await lookupProfile(mid, fetchImpl);
  return ok({ profile });
}

function bilibiliMessage(error) {
  switch (error.code) {
    case "invalid_mid":
      return "缺少有效的用户标识。";
    case "bilibili_timeout":
      return "B站服务响应超时，请稍后再试。";
    case "bilibili_rate_limited":
      return "B站暂时限制了请求，请稍后再试。";
    case "bilibili_unreachable":
    case "bilibili_unavailable":
    case "bilibili_bad_response":
    default:
      return "暂时无法获取主播信息。";
  }
}

export async function handleRequest(request, env, ctx, deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const origin = request.headers.get("Origin");

  if (path === HEALTH_PATH) {
    if (method !== "GET") {
      return methodNotAllowed("GET");
    }
    return json({ ok: true });
  }

  let config;
  try {
    config = loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return addCors(
        fail(503, "service_unconfigured", "服务尚未完成配置。"),
        exactConfiguredOrigin(env, origin),
      );
    }
    throw error;
  }

  if (origin && !config.allowedOrigins.includes(origin)) {
    return addCors(
      fail(403, "origin_not_allowed", "请求来源不被允许。"),
      null,
    );
  }

  try {
    if (method === "OPTIONS") {
      if (path !== LOGIN_PATH && path !== EDITOR_PATH && path !== PROFILE_PATH) {
        return addCors(fail(404, "not_found", "接口不存在。"), origin);
      }
      return noContent({
        ...corsHeaders(origin),
        "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400",
      });
    }

    if (path === LOGIN_PATH) {
      if (method !== "POST") return addCors(methodNotAllowed("POST"), origin);
      return addCors(await handleLogin(request, env, config), origin);
    }

    if (path === EDITOR_PATH) {
      if (method === "GET") {
        return addCors(await handleGetSongs(request, config, fetchImpl), origin);
      }
      if (method === "PUT") {
        return addCors(
          await handlePutSongs(request, env, config, fetchImpl),
          origin,
        );
      }
      return addCors(methodNotAllowed("GET, PUT"), origin);
    }

    if (path === PROFILE_PATH) {
      if (method !== "GET") return addCors(methodNotAllowed("GET"), origin);
      return addCors(await handleBilibiliProfile(request, config, fetchImpl), origin);
    }

    return addCors(fail(404, "not_found", "接口不存在。"), origin);
  } catch (error) {
    if (error instanceof AuthError) {
      return addCors(fail(error.status, error.code, error.message), origin);
    }
    if (error instanceof BilibiliError) {
      const headers = {};
      if (error.retryAfter) headers["Retry-After"] = error.retryAfter;
      return addCors(
        fail(error.status, error.code, bilibiliMessage(error), headers),
        origin,
      );
    }
    if (error instanceof HttpError) {
      return addCors(
        fail(error.status, error.code, error.message, error.headers),
        origin,
      );
    }
    if (error instanceof GitHubError) {
      const headers = {};
      if (error.retryAfter) headers["Retry-After"] = error.retryAfter;
      return addCors(
        fail(error.status, error.code, githubMessage(error), headers),
        origin,
      );
    }
    console.error("internal_error");
    return addCors(fail(500, "internal_error", "服务内部错误。"), origin);
  }
}

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
};
