import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_FIELD_LENGTH,
  MAX_SONGS,
  serializeSongs,
  validateSongs,
} from "../src/validation.js";

test("accepts a normal song array and trims fields", () => {
  const result = validateSongs([
    { id: 1, title: "  爱爱爱  ", artist: " 方大同 " },
    { id: 2, title: "今天你要嫁给我", artist: "陶喆、蔡依林" },
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.songs, [
    { id: 1, title: "爱爱爱", artist: "方大同" },
    { id: 2, title: "今天你要嫁给我", artist: "陶喆、蔡依林" },
  ]);
  assert.deepEqual(result.warnings, []);
});

test("accepts an empty array", () => {
  const result = validateSongs([]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.songs, []);
});

test("rejects non-arrays and null", () => {
  assert.equal(validateSongs(null).ok, false);
  assert.equal(validateSongs({ id: 1 }).ok, false);
  assert.equal(validateSongs("songs").ok, false);
});

test("rejects duplicate IDs", () => {
  const result = validateSongs([
    { id: 1, title: "A", artist: "B" },
    { id: 1, title: "C", artist: "D" },
  ]);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.path.includes(".id")));
});

test("rejects non-integer and non-positive IDs", () => {
  for (const id of ["1", 1.5, 0, -1, null, true]) {
    const result = validateSongs([{ id, title: "A", artist: "B" }]);
    assert.equal(result.ok, false, `id=${String(id)}`);
  }
});

test("rejects empty or whitespace-only title and artist", () => {
  assert.equal(validateSongs([{ id: 1, title: " ", artist: "B" }]).ok, false);
  assert.equal(validateSongs([{ id: 1, title: "A", artist: "\t" }]).ok, false);
});

test("rejects fields longer than the limit", () => {
  const tooLong = "a".repeat(MAX_FIELD_LENGTH + 1);
  assert.equal(validateSongs([{ id: 1, title: tooLong, artist: "B" }]).ok, false);
  assert.equal(validateSongs([{ id: 1, title: "A", artist: tooLong }]).ok, false);
});

test("rejects invalid Unicode and control characters", () => {
  assert.equal(validateSongs([{ id: 1, title: "\uD800", artist: "B" }]).ok, false);
  assert.equal(validateSongs([{ id: 1, title: "A\u0000B", artist: "B" }]).ok, false);
  assert.equal(validateSongs([{ id: 1, title: "A\nB", artist: "B" }]).ok, false);
});

test("accepts emoji, Chinese, Latin and special characters", () => {
  const result = validateSongs([
    { id: 1, title: "Nothing’s Gonna Change My Love for You", artist: "方大同" },
    { id: 2, title: "我落泪·情绪零碎", artist: "周杰伦" },
    { id: 3, title: "怪天气 ☁️", artist: "YELLOW 黄宣、9m88" },
    { id: 4, title: "你怎么连话都说不清楚（现场版）", artist: "周杰伦" },
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.songs.length, 4);
});

test("rejects unknown fields", () => {
  const result = validateSongs([
    { id: 1, title: "A", artist: "B", paid: true },
  ]);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.path.includes("paid")));
});

test("rejects missing fields", () => {
  const result = validateSongs([{ id: 1, title: "A" }]);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.path.includes("artist")));
});

test("rejects more than the maximum number of songs", () => {
  const songs = Array.from({ length: MAX_SONGS + 1 }, (_, index) => ({
    id: index + 1,
    title: `Song ${index + 1}`,
    artist: "Artist",
  }));
  assert.equal(validateSongs(songs).ok, false);
});

test("warns about duplicate title and artist but does not reject", () => {
  const result = validateSongs([
    { id: 1, title: "Same", artist: "Artist" },
    { id: 2, title: "Same", artist: "Artist" },
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0].message, /相同/);
});

test("serialization is UTF-8 JSON with a trailing newline", () => {
  const text = serializeSongs([{ id: 1, title: "爱", artist: "方" }]);
  assert.ok(text.endsWith("\n"));
  assert.match(text, /爱/);
  assert.deepEqual(JSON.parse(text), [{ id: 1, title: "爱", artist: "方" }]);
});
