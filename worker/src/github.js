import { serializeSongs } from "./validation.js";

const API_VERSION = "2026-03-10";
const USER_AGENT = "Virtual-Archive-Joy-Songlist-Editor";

export class GitHubError extends Error {
  constructor(code, status, options = {}) {
    super(code);
    this.name = "GitHubError";
    this.code = code;
    this.status = status;
    this.retryAfter = options.retryAfter ?? null;
    this.cause = options.cause;
  }
}

function apiUrl(config, withRef = false) {
  const path = config.githubFilePath
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  const base = `https://api.github.com/repos/${encodeURIComponent(
    config.githubOwner,
  )}/${encodeURIComponent(config.githubRepo)}/contents/${path}`;
  return withRef ? `${base}?ref=${encodeURIComponent(config.githubBranch)}` : base;
}

function headers(config, withBody = false) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${config.githubToken}`,
    "X-GitHub-Api-Version": API_VERSION,
    "User-Agent": USER_AGENT,
    ...(withBody ? { "Content-Type": "application/json" } : {}),
  };
}

function timeoutSignal(milliseconds) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function mapResponseError(response, body) {
  const status = response.status;
  const message = typeof body?.message === "string" ? body.message.toLowerCase() : "";

  if (status === 409) {
    return new GitHubError("conflict", 409);
  }
  if (status === 422) {
    if (message.includes("sha") || message.includes("does not match")) {
      return new GitHubError("conflict", 409);
    }
    return new GitHubError("github_validation_failed", 502);
  }
  if (status === 401) {
    return new GitHubError("github_auth_failed", 502);
  }
  if (status === 403) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    if (remaining === "0") {
      return new GitHubError("github_rate_limited", 503, {
        retryAfter: response.headers.get("retry-after"),
      });
    }
    return new GitHubError("github_forbidden", 502);
  }
  if (status === 404) {
    return new GitHubError("github_not_found", 502);
  }
  if (status === 429) {
    return new GitHubError("github_rate_limited", 503, {
      retryAfter: response.headers.get("retry-after"),
    });
  }
  if (status >= 500) {
    return new GitHubError("github_unavailable", 503);
  }
  return new GitHubError("github_error", 502);
}

async function request(config, fetchImpl, url, init) {
  const timeout = timeoutSignal(config.githubTimeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: timeout.signal });
  } catch (error) {
    throw new GitHubError("github_unreachable", 503, { cause: error });
  } finally {
    timeout.clear();
  }
}

export function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(text);
  const chunks = [];
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join(""));
}

export function decodeBase64Utf8(value) {
  const binary = atob(String(value).replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export async function getSongsFile(config, fetchImpl = fetch) {
  const response = await request(config, fetchImpl, apiUrl(config, true), {
    method: "GET",
    headers: headers(config),
  });

  if (!response.ok) {
    throw mapResponseError(response, await readJson(response));
  }

  const data = await readJson(response);
  if (
    !data ||
    data.type !== "file" ||
    data.encoding !== "base64" ||
    typeof data.content !== "string" ||
    typeof data.sha !== "string" ||
    !/^[0-9a-f]{40}$/i.test(data.sha)
  ) {
    throw new GitHubError("github_invalid_response", 502);
  }

  let text;
  try {
    text = decodeBase64Utf8(data.content);
  } catch {
    throw new GitHubError("github_invalid_response", 502);
  }

  let songs;
  try {
    songs = JSON.parse(text);
  } catch {
    throw new GitHubError("remote_invalid_json", 502);
  }

  return { songs, sha: data.sha, text };
}

async function recoverAmbiguousWrite(config, fetchImpl, expectedText, expectedSha) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const remote = await getSongsFile(config, fetchImpl);
      if (remote.sha !== expectedSha && remote.text === expectedText) {
        return {
          commitSha: null,
          commitUrl: null,
          contentSha: remote.sha,
          recovered: true,
        };
      }
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    } catch {
      if (attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  return null;
}

export async function putSongsFile(
  config,
  songs,
  expectedSha,
  fetchImpl = fetch,
) {
  const text = serializeSongs(songs);
  const body = {
    message: `Update song list (${songs.length} tracks) via editor`,
    content: encodeUtf8Base64(text),
    sha: expectedSha,
    branch: config.githubBranch,
    author: {
      name: config.commitAuthorName,
      email: config.commitAuthorEmail,
    },
    committer: {
      name: config.commitAuthorName,
      email: config.commitAuthorEmail,
    },
  };

  let response;
  try {
    response = await request(config, fetchImpl, apiUrl(config), {
      method: "PUT",
      headers: headers(config, true),
      body: JSON.stringify(body),
    });
  } catch (error) {
    const recovered = await recoverAmbiguousWrite(config, fetchImpl, text, expectedSha);
    if (recovered) return recovered;
    throw error;
  }

  if (response.status === 409) {
    throw new GitHubError("conflict", 409);
  }

  if (!response.ok) {
    const mapped = mapResponseError(response, await readJson(response));
    if (mapped.status >= 500) {
      const recovered = await recoverAmbiguousWrite(config, fetchImpl, text, expectedSha);
      if (recovered) return recovered;
    }
    throw mapped;
  }

  const data = await readJson(response);
  if (!data || typeof data.commit?.sha !== "string") {
    throw new GitHubError("github_invalid_response", 502);
  }

  return {
    commitSha: data.commit.sha,
    commitUrl: typeof data.commit.html_url === "string" ? data.commit.html_url : null,
    contentSha: typeof data.content?.sha === "string" ? data.content.sha : expectedSha,
    recovered: false,
  };
}
