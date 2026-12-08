// Bilibili profile lookup used by the public song-list page.
// The browser cannot call bilibili directly (CORS blocks non-bilibili origins and
// JSONP is also rejected), so the Worker proxies the two public endpoints and
// returns a single JSON payload with the same exact-origin CORS as the rest of
// the API.
//
// Sources (both public, no authentication):
//   - https://api.bilibili.com/x/web-interface/card?mid=<mid>  -> avatar (face), name
//   - https://api.live.bilibili.com/room/v1/Room/getRoomInfoOld?mid=<mid> -> roomid
//
// Only these two pieces of public data are read; nothing is stored or cached.

const USER_AGENT = "Virtual-Archive-Joy-Songlist-Editor";
const CARD_API = "https://api.bilibili.com/x/web-interface/card";
const ROOM_API = "https://api.live.bilibili.com/room/v1/Room/getRoomInfoOld";
const DEFAULT_TIMEOUT_MS = 5000;

export class BilibiliError extends Error {
  constructor(code, status, options = {}) {
    super(code);
    this.name = "BilibiliError";
    this.code = code;
    this.status = status;
    this.retryAfter = options.retryAfter ?? null;
    this.cause = options.cause;
  }
}

function timeoutSignal(milliseconds) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

async function fetchJson(url, timeoutMs, fetchImpl) {
  const timeout = timeoutSignal(timeoutMs);
  let response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      redirect: "follow",
      signal: timeout.signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new BilibiliError("bilibili_timeout", 504, { cause: error });
    }
    throw new BilibiliError("bilibili_unreachable", 502, { cause: error });
  } finally {
    timeout.clear();
  }

  if (!response.ok) {
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("Retry-After") || 0);
      throw new BilibiliError("bilibili_rate_limited", 502, { retryAfter });
    }
    throw new BilibiliError("bilibili_unavailable", 502);
  }

  try {
    return await response.json();
  } catch (error) {
    throw new BilibiliError("bilibili_bad_response", 502, { cause: error });
  }
}

function toHttps(value) {
  if (typeof value !== "string" || value === "") return null;
  if (value.startsWith("http://")) return "https://" + value.slice(7);
  if (value.startsWith("https://") || value.startsWith("//")) {
    return value.startsWith("//") ? "https:" + value : value;
  }
  return null;
}

function positiveIntString(value) {
  return typeof value === "string" && /^[0-9]{1,12}$/.test(value);
}

function readCard(payload) {
  // The card API nests the profile under data.card.
  const card = payload?.data?.card;
  if (!card || typeof card !== "object") return { name: null, face: null };

  const mid = String(card.mid ?? "");
  if (!positiveIntString(mid) || mid === "0") return { name: null, face: null };

  const name =
    typeof card.name === "string" && card.name.trim() !== ""
      ? card.name.trim()
      : null;
  const face = toHttps(card.face);
  return { name, face };
}

function readRoom(payload) {
  // roomid is 0 when the account has no live room configured.
  const data = payload?.data;
  if (!data || typeof data !== "object") return { roomId: null, liveStatus: null };

  const roomId =
    typeof data.roomid === "number" && Number.isInteger(data.roomid) && data.roomid > 0
      ? data.roomid
      : null;
  const liveStatus =
    typeof data.liveStatus === "number" &&
    Number.isInteger(data.liveStatus) &&
    data.liveStatus >= 0
      ? data.liveStatus
      : null;
  return { roomId, liveStatus };
}

/**
 * Fetch a bilibili user's public avatar, name and live-room id from a UID.
 * Returns whatever is available; an empty account yields null fields rather
 * than an error, but a transport/upstream failure throws BilibiliError.
 */
export async function lookupProfile(mid, fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS) {
  if (!positiveIntString(mid)) {
    throw new BilibiliError("invalid_mid", 400);
  }

  const [card, room] = await Promise.all([
    fetchJson(`${CARD_API}?mid=${encodeURIComponent(mid)}`, timeoutMs, fetchImpl),
    fetchJson(`${ROOM_API}?mid=${encodeURIComponent(mid)}`, timeoutMs, fetchImpl),
  ]);

  const cardInfo = readCard(card);
  const roomInfo = readRoom(room);

  const roomUrl = roomInfo.roomId
    ? `https://live.bilibili.com/${roomInfo.roomId}`
    : null;

  return {
    mid,
    name: cardInfo.name,
    face: cardInfo.face,
    roomId: roomInfo.roomId,
    roomUrl,
    liveStatus: roomInfo.liveStatus,
    spaceUrl: `https://space.bilibili.com/${mid}`,
  };
}

export function parseMid(raw) {
  const value = String(raw ?? "").trim();
  if (!positiveIntString(value) || value === "0") return null;
  return value;
}
