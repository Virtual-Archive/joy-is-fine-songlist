import test from "node:test";
import assert from "node:assert/strict";

import { handleRequest } from "../src/index.js";
import {
  baseEnv,
  callWorker,
  jsonResponse,
} from "./helpers.js";

// A bilibili mock that serves both endpoints and records what was requested.
function biliMock(card, room, overrides = {}) {
  return async function fetchImpl(url, init = {}) {
    const target = String(url);
    const record = { url: target, method: init.method || "GET" };
    overrides.onRequest?.(record);

    if (overrides.failNetwork) {
      throw new TypeError("fetch failed");
    }

    if (target.includes("api.bilibili.com/x/web-interface/card")) {
      return jsonResponse(overrides.cardStatus ?? 200, card);
    }
    if (target.includes("api.live.bilibili.com/room/v1/Room/getRoomInfoOld")) {
      return jsonResponse(overrides.roomStatus ?? 200, room);
    }
    return jsonResponse(404, { message: "unexpected url" });
  };
}

const CARD_OK = {
  code: 0,
  data: {
    card: {
      mid: "2077227",
      name: "某主播",
      face: "http://i0.hdslb.com/bfs/face/abc.jpg",
      sign: "签名",
    },
  },
};

const ROOM_OK = {
  code: 0,
  data: { roomid: 1024, title: "直播间", liveStatus: 1, online: 123 },
};

const ROOM_NONE = { code: 0, data: { roomid: 0, title: "", liveStatus: 0 } };

function profileEnv(overrides = {}) {
  return baseEnv(overrides);
}

test("profile returns avatar, name, room and space urls", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    env,
    origin: "https://virtual-archive.github.io",
    fetchImpl: biliMock(CARD_OK, ROOM_OK),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.success, true);
  assert.deepEqual(data.profile, {
    mid: "2077227",
    name: "某主播",
    face: "https://i0.hdslb.com/bfs/face/abc.jpg",
    roomId: 1024,
    roomUrl: "https://live.bilibili.com/1024",
    liveStatus: 1,
    spaceUrl: "https://space.bilibili.com/2077227",
  });
});

test("profile upgrades http avatar to https", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    env,
    origin: "https://virtual-archive.github.io",
    fetchImpl: biliMock(CARD_OK, ROOM_NONE),
  });
  const data = await response.json();
  assert.equal(data.profile.face, "https://i0.hdslb.com/bfs/face/abc.jpg");
});

test("profile returns nulls when account has no live room", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    env,
    origin: "https://virtual-archive.github.io",
    fetchImpl: biliMock(CARD_OK, ROOM_NONE),
  });
  const data = await response.json();
  assert.equal(data.profile.roomId, null);
  assert.equal(data.profile.roomUrl, null);
  assert.equal(data.profile.liveStatus, 0);
});

test("profile returns null face/name when card is empty", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    env,
    origin: "https://virtual-archive.github.io",
    fetchImpl: biliMock({ code: 0, data: {} }, ROOM_OK),
  });
  const data = await response.json();
  assert.equal(data.profile.name, null);
  assert.equal(data.profile.face, null);
  assert.equal(data.profile.roomId, 1024);
});

test("profile rejects missing or invalid mid", async () => {
  const env = profileEnv();
  for (const query of ["", "?mid=", "?mid=abc", "?mid=-1", "?mid=0"]) {
    const response = await callWorker(handleRequest, `/api/bilibili/profile${query}`, {
      env,
      origin: "https://virtual-archive.github.io",
      fetchImpl: async () => {
        throw new Error("must not be called");
      },
    });
    assert.equal(response.status, 400);
    const data = await response.json();
    assert.equal(data.error.code, "invalid_mid");
  }
});

test("profile rejects non-GET methods", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    method: "POST",
    env,
    origin: "https://virtual-archive.github.io",
  });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET");
});

test("profile OPTIONS preflight is allowed", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile", {
    method: "OPTIONS",
    env,
    origin: "https://virtual-archive.github.io",
  });
  assert.equal(response.status, 204);
  assert.equal(
    response.headers.get("Access-Control-Allow-Origin"),
    "https://virtual-archive.github.io",
  );
});

test("profile rejects disallowed origin", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    env,
    origin: "https://evil.example.com",
    fetchImpl: async () => {
      throw new Error("must not be called");
    },
  });
  assert.equal(response.status, 403);
  const data = await response.json();
  assert.equal(data.error.code, "origin_not_allowed");
});

test("profile returns 502 on upstream network failure", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    env,
    origin: "https://virtual-archive.github.io",
    fetchImpl: biliMock(CARD_OK, ROOM_OK, { failNetwork: true }),
  });
  assert.equal(response.status, 502);
  const data = await response.json();
  assert.equal(data.error.code, "bilibili_unreachable");
});

test("profile returns 502 when upstream is unavailable", async () => {
  const env = profileEnv();
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    env,
    origin: "https://virtual-archive.github.io",
    fetchImpl: biliMock(CARD_OK, ROOM_OK, { cardStatus: 500 }),
  });
  assert.equal(response.status, 502);
  const data = await response.json();
  assert.equal(data.error.code, "bilibili_unavailable");
});

test("profile propagates rate-limit Retry-After", async () => {
  const env = profileEnv();
  let fetchImpl = async (url) => {
    return new Response("rate limited", {
      status: 429,
      headers: { "Retry-After": "30", "content-type": "text/plain" },
    });
  };
  const response = await callWorker(handleRequest, "/api/bilibili/profile?mid=2077227", {
    env,
    origin: "https://virtual-archive.github.io",
    fetchImpl,
  });
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("Retry-After"), "30");
  const data = await response.json();
  assert.equal(data.error.code, "bilibili_rate_limited");
});
