export const MAX_SONGS = 1000;
export const MAX_FIELD_LENGTH = 200;
export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_LOGIN_BODY_BYTES = 4 * 1024;

const SONG_FIELDS = ["id", "title", "artist"];
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

function hasInvalidUnicode(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function validateText(value) {
  if (typeof value !== "string") {
    return { ok: false, message: "必须是字符串" };
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    return { ok: false, message: "不能为空" };
  }
  if (Array.from(trimmed).length > MAX_FIELD_LENGTH) {
    return { ok: false, message: `不能超过 ${MAX_FIELD_LENGTH} 个字符` };
  }
  if (hasInvalidUnicode(trimmed)) {
    return { ok: false, message: "包含非法 Unicode 字符" };
  }
  if (CONTROL_CHARS.test(trimmed)) {
    return { ok: false, message: "不能包含控制字符" };
  }
  return { ok: true, value: trimmed };
}

export function validateSongs(input) {
  const errors = [];

  if (!Array.isArray(input)) {
    return { ok: false, errors: [{ path: "$", message: "歌曲数据必须是数组" }] };
  }

  if (input.length > MAX_SONGS) {
    return {
      ok: false,
      errors: [{ path: "$", message: `歌曲数量不能超过 ${MAX_SONGS} 首` }],
    };
  }

  const seenIds = new Set();
  const duplicateGroups = new Map();
  const songs = [];
  const warnings = [];

  for (let index = 0; index < input.length; index += 1) {
    const item = input[index];
    const base = `$[${index}]`;

    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      errors.push({ path: base, message: "必须是对象" });
      continue;
    }

    for (const key of Object.keys(item)) {
      if (!SONG_FIELDS.includes(key)) {
        errors.push({ path: `${base}.${key}`, message: "不允许的字段" });
      }
    }

    for (const key of SONG_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(item, key)) {
        errors.push({ path: `${base}.${key}`, message: "缺少字段" });
      }
    }

    const id = item.id;
    if (!Number.isSafeInteger(id) || id <= 0) {
      errors.push({ path: `${base}.id`, message: "必须是正整数" });
    } else if (seenIds.has(id)) {
      errors.push({ path: `${base}.id`, message: "ID 重复" });
    } else {
      seenIds.add(id);
    }

    const title = validateText(item.title);
    if (!title.ok) errors.push({ path: `${base}.title`, message: title.message });

    const artist = validateText(item.artist);
    if (!artist.ok) errors.push({ path: `${base}.artist`, message: artist.message });

    if (title.ok && artist.ok) {
      const duplicateKey = `${title.value.normalize("NFKC").toLowerCase()}\u0000${artist.value
        .normalize("NFKC")
        .toLowerCase()}`;
      if (duplicateGroups.has(duplicateKey)) {
        warnings.push({
          path: base,
          message: `与第 ${duplicateGroups.get(duplicateKey) + 1} 首歌名和歌手相同`,
        });
      } else {
        duplicateGroups.set(duplicateKey, index);
      }
    }

    if (
      Number.isSafeInteger(id) &&
      id > 0 &&
      title.ok &&
      artist.ok
    ) {
      songs.push({ id, title: title.value, artist: artist.value });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors: errors.slice(0, 20) };
  }

  return { ok: true, songs, warnings: warnings.slice(0, 20) };
}

export function serializeSongs(songs) {
  return `${JSON.stringify(songs, null, 2)}\n`;
}
