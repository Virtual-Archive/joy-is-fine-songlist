const DEFAULTS = {
  GITHUB_OWNER: "Virtual-Archive",
  GITHUB_REPO: "joy-is-fine-songlist",
  GITHUB_BRANCH: "main",
  GITHUB_FILE_PATH: "data/songs.json",
  SESSION_TTL_SECONDS: "1800",
  GIT_AUTHOR_NAME: "Virtual-Archive",
  GIT_AUTHOR_EMAIL: "virtual-archive@example.invalid",
  GITHUB_TIMEOUT_MS: "10000",
};

const REQUIRED_SECRETS = [
  "EDITOR_PASSWORD",
  "GITHUB_TOKEN",
  "SESSION_SIGNING_KEY",
];

export class ConfigError extends Error {
  constructor(missing) {
    super("Worker configuration is incomplete");
    this.name = "ConfigError";
    this.missing = missing;
  }
}

function read(env, key) {
  const value = env?.[key];
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

function assertSafeName(value, field) {
  if (!/^[A-Za-z0-9_.-]+$/.test(value)) {
    throw new ConfigError([field]);
  }
}

function assertSafePath(value, field) {
  if (
    value === "" ||
    value.startsWith("/") ||
    value.includes("..") ||
    !/^[A-Za-z0-9._/-]+$/.test(value)
  ) {
    throw new ConfigError([field]);
  }
}

function normalizeOrigins(raw) {
  const origins = [];
  for (const part of raw.split(",")) {
    const value = part.trim().replace(/\/+$/, "");
    if (value === "") continue;
    if (value === "*") throw new ConfigError(["ALLOWED_ORIGINS"]);
    let url;
    try {
      url = new URL(value);
    } catch {
      throw new ConfigError(["ALLOWED_ORIGINS"]);
    }
    if (url.origin !== value) throw new ConfigError(["ALLOWED_ORIGINS"]);
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }
  if (origins.length === 0) throw new ConfigError(["ALLOWED_ORIGINS"]);
  return origins;
}

export function loadConfig(env) {
  const missing = [];

  for (const key of REQUIRED_SECRETS) {
    if (read(env, key) === "") missing.push(key);
  }
  if (missing.length > 0) throw new ConfigError(missing);

  const owner = read(env, "GITHUB_OWNER") || DEFAULTS.GITHUB_OWNER;
  const repo = read(env, "GITHUB_REPO") || DEFAULTS.GITHUB_REPO;
  const branch = read(env, "GITHUB_BRANCH") || DEFAULTS.GITHUB_BRANCH;
  const path = read(env, "GITHUB_FILE_PATH") || DEFAULTS.GITHUB_FILE_PATH;
  const allowedOriginsRaw = read(env, "ALLOWED_ORIGINS");

  assertSafeName(owner, "GITHUB_OWNER");
  assertSafeName(repo, "GITHUB_REPO");
  assertSafePath(branch, "GITHUB_BRANCH");
  assertSafePath(path, "GITHUB_FILE_PATH");
  if (allowedOriginsRaw === "") throw new ConfigError(["ALLOWED_ORIGINS"]);

  const editorPassword = read(env, "EDITOR_PASSWORD");
  const signingKey = read(env, "SESSION_SIGNING_KEY");
  if (editorPassword.length < 8) throw new ConfigError(["EDITOR_PASSWORD"]);
  if (signingKey.length < 32) throw new ConfigError(["SESSION_SIGNING_KEY"]);

  const ttlRaw = read(env, "SESSION_TTL_SECONDS") || DEFAULTS.SESSION_TTL_SECONDS;
  const sessionTtl = Number.parseInt(ttlRaw, 10);
  if (!Number.isInteger(sessionTtl) || sessionTtl < 1 || sessionTtl > 86400) {
    throw new ConfigError(["SESSION_TTL_SECONDS"]);
  }

  const timeoutRaw = read(env, "GITHUB_TIMEOUT_MS") || DEFAULTS.GITHUB_TIMEOUT_MS;
  const githubTimeoutMs = Number.parseInt(timeoutRaw, 10);
  if (!Number.isInteger(githubTimeoutMs) || githubTimeoutMs < 1000 || githubTimeoutMs > 30000) {
    throw new ConfigError(["GITHUB_TIMEOUT_MS"]);
  }

  const commitAuthorName = read(env, "GIT_AUTHOR_NAME") || DEFAULTS.GIT_AUTHOR_NAME;
  const commitAuthorEmail = read(env, "GIT_AUTHOR_EMAIL") || DEFAULTS.GIT_AUTHOR_EMAIL;
  if (commitAuthorName === "" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(commitAuthorEmail)) {
    throw new ConfigError(["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL"]);
  }

  return {
    githubOwner: owner,
    githubRepo: repo,
    githubBranch: branch,
    githubFilePath: path,
    githubToken: read(env, "GITHUB_TOKEN"),
    allowedOrigins: normalizeOrigins(allowedOriginsRaw),
    editorPassword,
    signingKey,
    sessionTtl,
    githubTimeoutMs,
    commitAuthorName,
    commitAuthorEmail,
  };
}
