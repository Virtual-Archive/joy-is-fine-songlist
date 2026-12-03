import { SignJWT, jwtVerify } from "jose";

export const ISSUER = "joy-songlist-editor";
export const AUDIENCE = "joy-songlist-editor";
export const SCOPE = "songs:write";

const encoder = new TextEncoder();

export class AuthError extends Error {
  constructor(code, message, status = 401) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.status = status;
  }
}

function signingKey(secret) {
  return encoder.encode(secret);
}

async function digest(value) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(value)),
  );
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) {
    difference |= a[i] ^ b[i];
  }
  return difference === 0;
}

export async function verifyPassword(input, expected) {
  if (typeof input !== "string" || typeof expected !== "string") return false;
  const [actualHash, expectedHash] = await Promise.all([
    digest(input),
    digest(expected),
  ]);
  return constantTimeEqual(actualHash, expectedHash);
}

export async function issueSession(config, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000);
  return new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject("editor")
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + config.sessionTtl)
    .sign(signingKey(config.signingKey));
}

export async function verifySession(token, config) {
  if (typeof token !== "string" || token.length === 0 || token.length > 4096) {
    throw new AuthError("unauthorized", "请先登录");
  }

  let payload;
  try {
    const result = await jwtVerify(token, signingKey(config.signingKey), {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["HS256"],
      clockTolerance: 5,
    });
    payload = result.payload;
  } catch (error) {
    if (error?.code === "ERR_JWT_EXPIRED") {
      throw new AuthError("token_expired", "登录已过期，请重新登录");
    }
    throw new AuthError("unauthorized", "登录凭证无效");
  }

  if (payload.sub !== "editor" || payload.scope !== SCOPE) {
    throw new AuthError("forbidden", "会话没有编辑权限", 403);
  }

  return payload;
}

export function extractBearer(request) {
  const header = request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(
    header.trim(),
  );
  return match ? match[1] : null;
}
