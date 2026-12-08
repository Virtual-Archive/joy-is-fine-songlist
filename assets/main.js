// 乔伊乔伊不好 song list - public static page plus an optional GitHub-backed editor.
// No frameworks, no third-party runtime dependencies, no tracking.
(() => {
  "use strict";

  const CONFIG = window.SONGLIST_EDITOR_CONFIG || {};
  const rawWorkerUrl =
    typeof CONFIG.workerUrl === "string"
      ? CONFIG.workerUrl.trim().replace(/\/+$/, "")
      : "";

  function isSafeWorkerUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:") return true;
      return (
        url.protocol === "http:" &&
        (url.hostname === "localhost" || url.hostname === "127.0.0.1")
      );
    } catch {
      return false;
    }
  }

  const WORKER_URL =
    isSafeWorkerUrl(rawWorkerUrl) && !/REPLACE-WITH-WORKER/i.test(rawWorkerUrl)
      ? rawWorkerUrl
      : "";
  const WORKER_CONFIGURED = WORKER_URL !== "";

  const MAX_EDITOR_SONGS = 1000;
  const MAX_EDITOR_FIELD = 200;
  const MAX_EDITOR_FILE_BYTES = 512 * 1024;
  const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;
  const STREAMER =
    CONFIG.streamer && typeof CONFIG.streamer === "object"
      ? CONFIG.streamer
      : {};

  const state = {
    songs: [],
    filtered: [],
    query: "",
    artist: "",
    lastRandomId: null,
    randomSong: null,
    positionById: new Map(),
  };

  const els = {
    search: document.getElementById("song-search"),
    artistFilter: document.getElementById("artist-filter"),
    clearBtn: document.getElementById("clear-btn"),
    emptyClear: document.getElementById("empty-clear"),
    randomBtn: document.getElementById("random-btn"),
    randomPanel: document.getElementById("random-panel"),
    randomTitle: document.getElementById("random-title"),
    randomArtist: document.getElementById("random-artist"),
    randomCopyBtn: document.getElementById("random-copy-btn"),
    list: document.getElementById("song-list"),
    count: document.getElementById("result-count"),
    heroTotal: document.getElementById("hero-total"),
    streamerAvatar: document.getElementById("streamer-avatar"),
    streamerAvatarLink: document.getElementById("streamer-avatar-link"),
    streamerLive: document.getElementById("streamer-live"),
    streamerSpace: document.getElementById("streamer-space"),
    loadState: document.getElementById("load-state"),
    emptyState: document.getElementById("empty-state"),
    liveStatus: document.getElementById("live-status"),
    year: document.getElementById("year"),
    editBtn: document.getElementById("edit-btn"),
    themeToggle: document.getElementById("theme-toggle"),
    loginDialog: document.getElementById("login-dialog"),
    loginForm: document.getElementById("login-form"),
    loginPassword: document.getElementById("login-password"),
    loginToggle: document.getElementById("login-toggle"),
    loginSubmit: document.getElementById("login-submit"),
    loginClose: document.getElementById("login-close"),
    loginCancel: document.getElementById("login-cancel"),
    loginError: document.getElementById("login-error"),
    editorDialog: document.getElementById("editor-dialog"),
    editorClose: document.getElementById("editor-close"),
    editorStatus: document.getElementById("editor-status"),
    editorAddForm: document.getElementById("editor-add-form"),
    editorNewTitle: document.getElementById("editor-new-title"),
    editorNewArtist: document.getElementById("editor-new-artist"),
    editorSearch: document.getElementById("editor-search"),
    editorCount: document.getElementById("editor-count"),
    editorList: document.getElementById("editor-list"),
    editorEmpty: document.getElementById("editor-empty"),
    editorAlert: document.getElementById("editor-alert"),
    editorImportBtn: document.getElementById("editor-import-btn"),
    editorImportFile: document.getElementById("editor-import-file"),
    editorExportJson: document.getElementById("editor-export-json"),
    editorExportCsv: document.getElementById("editor-export-csv"),
    editorSave: document.getElementById("editor-save"),
    editorCancel: document.getElementById("editor-cancel"),
    editorLogout: document.getElementById("editor-logout"),
    conflictPanel: document.getElementById("conflict-panel"),
    conflictReload: document.getElementById("conflict-reload"),
    conflictDismiss: document.getElementById("conflict-dismiss"),
    conflictExportJson: document.getElementById("conflict-export-json"),
    conflictExportCsv: document.getElementById("conflict-export-csv"),
  };

  const copyTimers = new WeakMap();
  let sessionToken = null;
  let loginForReauth = false;
  let loginAttempt = 0;

  const editor = {
    open: false,
    songs: [],
    sha: null,
    baseline: "",
    query: "",
    saving: false,
    conflict: false,
    tempId: -1,
    pollToken: 0,
  };

  const normalize = (value) =>
    String(value ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\u2018\u2019\u0060\u00b4]/g, "'")
      .replace(/\s+/g, " ")
      .trim();

  const splitArtists = (artist) =>
    String(artist ?? "")
      .split("、")
      .map((name) => name.trim())
      .filter(Boolean);

  function announce(message) {
    if (!els.liveStatus) return;
    els.liveStatus.textContent = "";
    window.setTimeout(() => {
      els.liveStatus.textContent = message;
    }, 30);
  }

  function sleep(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  function setStreamerLink(anchor, href) {
    if (!anchor) return;
    if (typeof href === "string" && /^https:\/\//i.test(href)) {
      anchor.href = href;
      anchor.hidden = false;
    } else {
      anchor.hidden = true;
    }
  }

  const THEME_KEY = "songlist.theme.v1";

  function applyTheme(theme) {
    const isDark = theme === "dark";
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    document.documentElement.style.colorScheme = isDark ? "dark" : "light";
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", isDark ? "#12100e" : "#f7f4ee");
    }
    if (els.themeToggle) {
      els.themeToggle.setAttribute("aria-pressed", isDark ? "true" : "false");
      els.themeToggle.setAttribute(
        "aria-label",
        isDark ? "切换到浅色主题" : "切换到深色主题",
      );
    }
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  }

  const STREAMER_CACHE_KEY = "songlist.streamer.profile.v1";
  const STREAMER_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

  function readStreamerCache() {
    try {
      const raw = window.localStorage.getItem(STREAMER_CACHE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      return data;
    } catch {
      return null;
    }
  }

  function writeStreamerCache(mid, profile) {
    try {
      window.localStorage.setItem(
        STREAMER_CACHE_KEY,
        JSON.stringify({
          mid,
          name: profile.name || "",
          face: profile.face || "",
          roomUrl: profile.roomUrl || "",
          spaceUrl: profile.spaceUrl || "",
          cachedAt: Date.now(),
        }),
      );
    } catch {
      // Storage may be unavailable; keep going without caching.
    }
  }

  function manualStreamerProfile() {
    return {
      name: typeof STREAMER.name === "string" ? STREAMER.name.trim() : "",
      face: typeof STREAMER.avatarUrl === "string" ? STREAMER.avatarUrl.trim() : "",
      roomUrl: typeof STREAMER.liveUrl === "string" ? STREAMER.liveUrl.trim() : "",
      spaceUrl: typeof STREAMER.spaceUrl === "string" ? STREAMER.spaceUrl.trim() : "",
    };
  }

  function renderStreamer(profile) {
    const hasFace = typeof profile.face === "string" && profile.face !== "";

    if (els.streamerAvatar) {
      if (hasFace) {
        els.streamerAvatar.src = profile.face;
        els.streamerAvatar.alt = profile.name
          ? `${profile.name} 的头像`
          : "主播头像";
        els.streamerAvatar.hidden = false;
        els.streamerAvatar.addEventListener(
          "error",
          () => {
            els.streamerAvatar.hidden = true;
          },
          { once: true },
        );
      } else {
        els.streamerAvatar.hidden = true;
      }
    }

    if (els.streamerAvatarLink) {
      els.streamerAvatarLink.hidden = !hasFace;
      const space = profile.spaceUrl || profile.roomUrl;
      if (typeof space === "string" && /^https:\/\//i.test(space)) {
        els.streamerAvatarLink.href = space;
      } else {
        els.streamerAvatarLink.removeAttribute("href");
      }
    }

    setStreamerLink(els.streamerLive, profile.roomUrl);
    setStreamerLink(els.streamerSpace, profile.spaceUrl);
  }

  async function fetchStreamerProfile(mid) {
    const url = `${WORKER_URL}/api/bilibili/profile?mid=${encodeURIComponent(mid)}`;
    const response = await fetch(url, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
    });
    if (!response.ok) return null;
    const data = await response.json();
    const p = data?.profile;
    if (!p || typeof p !== "object") return null;
    return {
      name: typeof p.name === "string" ? p.name : "",
      face: typeof p.face === "string" ? p.face : "",
      roomUrl: typeof p.roomUrl === "string" ? p.roomUrl : "",
      spaceUrl: typeof p.spaceUrl === "string" ? p.spaceUrl : "",
    };
  }

  async function loadStreamer() {
    if (!els.streamerAvatar) return;

    const mid = typeof STREAMER.mid === "string" ? STREAMER.mid.trim() : "";
    const manual = manualStreamerProfile();
    const cached = readStreamerCache();
    const cacheFresh = Boolean(
      cached &&
        cached.mid === mid &&
        typeof cached.cachedAt === "number" &&
        Date.now() - cached.cachedAt < STREAMER_CACHE_TTL,
    );

    // Render instantly from a fresh cache, otherwise from the manual config,
    // so the avatar and links never wait on the network.
    const initial = cacheFresh
      ? {
          name: cached.name || manual.name,
          face: cached.face || manual.face,
          roomUrl: cached.roomUrl || manual.roomUrl,
          spaceUrl: cached.spaceUrl || manual.spaceUrl,
        }
      : manual;

    if (initial.face || initial.name || initial.roomUrl || initial.spaceUrl) {
      renderStreamer(initial);
    }

    // Revalidate once a week (or when the cache is missing / for another UID).
    if (mid && WORKER_CONFIGURED && !cacheFresh) {
      try {
        const fresh = await fetchStreamerProfile(mid);
        if (fresh) {
          const merged = {
            name: fresh.name || manual.name,
            face: fresh.face || manual.face,
            roomUrl: fresh.roomUrl || manual.roomUrl,
            spaceUrl: fresh.spaceUrl || manual.spaceUrl,
          };
          renderStreamer(merged);
          writeStreamerCache(mid, merged);
        }
      } catch {
        // Keep the manual/cached values.
      }
    }
  }

  function updatePositions() {
    state.positionById = new Map(
      state.songs.map((song, index) => [song.id, index + 1]),
    );
  }

  function buildArtistOptions() {
    const seen = new Set();
    const fragment = document.createDocumentFragment();
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "全部歌手";
    fragment.appendChild(all);

    for (const song of state.songs) {
      for (const name of splitArtists(song.artist)) {
        if (seen.has(name)) continue;
        seen.add(name);
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        fragment.appendChild(option);
      }
    }
    els.artistFilter.replaceChildren(fragment);
  }

  function updateSummary() {
    const total = state.songs.length;
    const shown = state.filtered.length;
    const filtering = state.query.trim() !== "" || state.artist !== "";
    els.count.textContent = filtering
      ? `显示 ${shown} / 共 ${total} 首`
      : `共 ${total} 首`;
    if (els.heroTotal) els.heroTotal.textContent = String(total);
  }

  function hideRandom() {
    state.randomSong = null;
    if (els.randomPanel) els.randomPanel.hidden = true;
  }

  function renderList() {
    const fragment = document.createDocumentFragment();

    for (const song of state.filtered) {
      const row = document.createElement("li");
      row.className = "song";

      const num = document.createElement("span");
      num.className = "song-num";
      num.setAttribute("aria-hidden", "true");
      const position = state.positionById.get(song.id) ?? 0;
      num.textContent = String(position).padStart(2, "0");

      const main = document.createElement("div");
      main.className = "song-main";

      const title = document.createElement("span");
      title.className = "song-title";
      title.textContent = song.title;

      const artist = document.createElement("span");
      artist.className = "song-artist";
      artist.textContent = song.artist;

      main.append(title, artist);

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "copy-btn";
      copyBtn.textContent = "复制";
      copyBtn.setAttribute("aria-label", `复制歌名：${song.title}`);
      copyBtn.addEventListener("click", () => copySong(song, copyBtn));

      row.append(num, main, copyBtn);
      fragment.appendChild(row);
    }

    els.list.replaceChildren(fragment);
    els.emptyState.hidden = state.filtered.length !== 0;
    els.loadState.hidden = true;

    const emptyText = els.emptyState.querySelector("p");
    if (emptyText) {
      emptyText.textContent =
        state.songs.length === 0
          ? "歌单还没有歌曲。"
          : "没有找到符合条件的歌曲。";
    }
  }

  function applyFilters() {
    const query = normalize(state.query);
    state.filtered = state.songs.filter((song) => {
      const artistOk =
        state.artist === "" || splitArtists(song.artist).includes(state.artist);
      const queryOk =
        query === "" ||
        normalize(song.title).includes(query) ||
        normalize(song.artist).includes(query);
      return artistOk && queryOk;
    });

    hideRandom();
    renderList();
    updateSummary();
  }

  function clearFilters() {
    state.query = "";
    state.artist = "";
    els.search.value = "";
    els.artistFilter.value = "";
    applyFilters();
    els.search.focus();
  }

  function setPublicSongs(songs) {
    state.songs = songs.map((song) => ({
      id: song.id,
      title: song.title,
      artist: song.artist,
    }));
    state.lastRandomId = null;
    state.query = "";
    state.artist = "";
    els.search.value = "";
    els.artistFilter.value = "";
    updatePositions();
    buildArtistOptions();
    applyFilters();
  }

  async function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch {
        // Fall through to the legacy path.
      }
    }

    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } finally {
      textarea.remove();
    }

    if (!ok) throw new Error("Clipboard copy failed");
  }

  async function copySong(song, button) {
    const label = button.textContent;
    try {
      await writeClipboard(song.title);
      button.textContent = "已复制";
      button.classList.add("is-copied");
      const previous = copyTimers.get(button);
      if (previous) window.clearTimeout(previous);
      const timer = window.setTimeout(() => {
        button.textContent = label;
        button.classList.remove("is-copied");
        copyTimers.delete(button);
      }, 1600);
      copyTimers.set(button, timer);
      announce(`已复制歌名：${song.title}`);
    } catch {
      announce("复制失败，请手动选择歌名");
      window.prompt("复制失败，请手动复制歌名：", song.title);
    }
  }

  function pickRandom() {
    if (state.filtered.length === 0) {
      announce("当前筛选没有歌曲可抽取");
      return;
    }

    let pool = state.filtered;
    if (pool.length > 1) {
      const withoutLast = pool.filter((song) => song.id !== state.lastRandomId);
      if (withoutLast.length > 0) pool = withoutLast;
    }

    const song = pool[Math.floor(Math.random() * pool.length)];
    state.lastRandomId = song.id;
    state.randomSong = song;

    els.randomTitle.textContent = song.title;
    els.randomArtist.textContent = song.artist;
    els.randomCopyBtn.textContent = "复制歌名";
    els.randomCopyBtn.classList.remove("is-copied");
    els.randomPanel.hidden = false;
    els.randomCopyBtn.onclick = () => copySong(song, els.randomCopyBtn);
    announce(`随机选中：${song.title}，${song.artist}`);
  }

  async function loadSongs() {
    try {
      const response = await fetch("data/songs.json", { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();

      const ids = new Set();
      const valid =
        Array.isArray(data) &&
        data.length <= MAX_EDITOR_SONGS &&
        data.every((song) => {
          if (
            !song ||
            !Number.isSafeInteger(song.id) ||
            song.id <= 0 ||
            typeof song.title !== "string" ||
            song.title.trim() === "" ||
            typeof song.artist !== "string" ||
            song.artist.trim() === "" ||
            ids.has(song.id)
          ) {
            return false;
          }
          ids.add(song.id);
          return true;
        });
      if (!valid) throw new Error("Invalid song data");

      state.songs = data.map((song) => ({
        id: song.id,
        title: song.title,
        artist: song.artist,
      }));
      updatePositions();
      buildArtistOptions();
      applyFilters();
    } catch (error) {
      console.error(error);
      els.loadState.textContent = "歌单加载失败，请刷新页面重试。";
      els.loadState.classList.add("is-error");
      els.count.textContent = "加载失败";
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Editor: shared helpers                                                   */
  /* ----------------------------------------------------------------------- */

  function canonicalSongs(songs) {
    return JSON.stringify(
      songs.map((song) => ({
        id: song.id,
        title: String(song.title ?? ""),
        artist: String(song.artist ?? ""),
      })),
    );
  }

  function isDirty() {
    return canonicalSongs(editor.songs) !== editor.baseline;
  }

  function setEditorStatus(text, stateName) {
    els.editorStatus.textContent = text;
    els.editorStatus.dataset.state = stateName;
  }

  function showEditorAlert(message, tone = "error") {
    els.editorAlert.textContent = message;
    els.editorAlert.dataset.tone = tone;
    els.editorAlert.hidden = false;
  }

  function clearEditorAlert() {
    els.editorAlert.textContent = "";
    els.editorAlert.hidden = true;
    delete els.editorAlert.dataset.tone;
  }

  function showConflictPanel() {
    editor.conflict = true;
    els.conflictPanel.hidden = false;
  }

  function hideConflictPanel() {
    els.conflictPanel.hidden = true;
  }

  function updateSaveButton() {
    els.editorSave.disabled =
      !editor.open ||
      editor.saving ||
      editor.sha === null ||
      !isDirty();
  }

  function refreshDirtyState() {
    if (!editor.open || editor.saving) return;
    if (!editor.conflict) {
      const dirty = isDirty();
      setEditorStatus(dirty ? "有未保存修改" : "未修改", dirty ? "dirty" : "idle");
    }
    updateSaveButton();
  }

  function setSaving(value) {
    editor.saving = value;
    els.editorSave.textContent = value ? "正在保存…" : "保存到 GitHub";
    els.editorDialog.setAttribute("aria-busy", value ? "true" : "false");
    updateSaveButton();
  }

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

  function validateEditorText(value, label) {
    if (typeof value !== "string") {
      return { ok: false, error: `${label}必须是字符串` };
    }
    const trimmed = value.trim();
    if (trimmed === "") return { ok: false, error: `${label}不能为空` };
    if (Array.from(trimmed).length > MAX_EDITOR_FIELD) {
      return { ok: false, error: `${label}不能超过 ${MAX_EDITOR_FIELD} 个字符` };
    }
    if (hasInvalidUnicode(trimmed)) {
      return { ok: false, error: `${label}包含非法字符` };
    }
    if (CONTROL_CHARS.test(trimmed)) {
      return { ok: false, error: `${label}不能包含控制字符` };
    }
    return { ok: true, value: trimmed };
  }

  function validateEditorSongs(input) {
    if (!Array.isArray(input)) {
      return { ok: false, error: "歌曲数据必须是数组" };
    }
    if (input.length > MAX_EDITOR_SONGS) {
      return { ok: false, error: `歌曲数量不能超过 ${MAX_EDITOR_SONGS} 首` };
    }

    const ids = new Set();
    const songs = [];
    for (let index = 0; index < input.length; index += 1) {
      const item = input[index];
      const where = `第 ${index + 1} 首`;
      if (item === null || typeof item !== "object" || Array.isArray(item)) {
        return { ok: false, error: `${where}的数据格式不正确` };
      }
      for (const key of Object.keys(item)) {
        if (!["id", "title", "artist"].includes(key)) {
          return { ok: false, error: `${where}包含未知字段` };
        }
      }
      if (!Number.isSafeInteger(item.id) || item.id <= 0) {
        return { ok: false, error: `${where}的 ID 无效` };
      }
      if (ids.has(item.id)) {
        return { ok: false, error: `${where}的 ID 重复` };
      }
      ids.add(item.id);

      const title = validateEditorText(item.title, "歌名");
      if (!title.ok) return { ok: false, error: `${where}：${title.error}` };
      const artist = validateEditorText(item.artist, "歌手");
      if (!artist.ok) return { ok: false, error: `${where}：${artist.error}` };

      songs.push({ id: item.id, title: title.value, artist: artist.value });
    }
    return { ok: true, songs };
  }

  function prepareEditorSongs() {
    let nextId =
      Math.max(
        0,
        ...editor.songs
          .filter((song) => Number.isSafeInteger(song.id) && song.id > 0)
          .map((song) => song.id),
      ) + 1;

    const prepared = editor.songs.map((song) => ({
      id: Number.isSafeInteger(song.id) && song.id > 0 ? song.id : nextId++,
      title: String(song.title ?? ""),
      artist: String(song.artist ?? ""),
    }));

    return validateEditorSongs(prepared);
  }

  function songsForExport() {
    let nextId =
      Math.max(
        0,
        ...editor.songs
          .filter((song) => Number.isSafeInteger(song.id) && song.id > 0)
          .map((song) => song.id),
      ) + 1;
    return editor.songs.map((song) => ({
      id: Number.isSafeInteger(song.id) && song.id > 0 ? song.id : nextId++,
      title: String(song.title ?? ""),
      artist: String(song.artist ?? ""),
    }));
  }

  /* ----------------------------------------------------------------------- */
  /* Editor: rendering                                                       */
  /* ----------------------------------------------------------------------- */

  function visibleEditorSongs() {
    const query = normalize(editor.query);
    if (query === "") return editor.songs;
    return editor.songs.filter(
      (song) =>
        normalize(song.title).includes(query) ||
        normalize(song.artist).includes(query),
    );
  }

  function renderEditor(focus = null) {
    const visible = visibleEditorSongs();
    const order = new Map(editor.songs.map((song, index) => [song.id, index]));
    const sortingPaused = editor.query.trim() !== "";
    const fragment = document.createDocumentFragment();

    for (const song of visible) {
      const index = order.get(song.id);
      const row = document.createElement("li");
      row.className = "editor-row";
      row.dataset.songId = String(song.id);

      const num = document.createElement("span");
      num.className = "editor-num";
      num.setAttribute("aria-hidden", "true");
      num.textContent = String(index + 1).padStart(2, "0");

      const fields = document.createElement("div");
      fields.className = "editor-row-fields";

      const title = document.createElement("input");
      title.type = "text";
      title.maxLength = MAX_EDITOR_FIELD;
      title.value = song.title;
      title.setAttribute("aria-label", `第 ${index + 1} 首歌名`);
      title.addEventListener("input", () =>
        updateEditorField(song.id, "title", title.value),
      );

      const artist = document.createElement("input");
      artist.type = "text";
      artist.maxLength = MAX_EDITOR_FIELD;
      artist.value = song.artist;
      artist.setAttribute("aria-label", `第 ${index + 1} 首歌手`);
      artist.addEventListener("input", () =>
        updateEditorField(song.id, "artist", artist.value),
      );

      fields.append(title, artist);

      const actions = document.createElement("div");
      actions.className = "editor-row-actions";

      const up = document.createElement("button");
      up.type = "button";
      up.className = "row-btn";
      up.dataset.action = "up";
      up.textContent = "↑";
      up.setAttribute("aria-label", `上移：${song.title}`);
      up.title = sortingPaused ? "搜索时暂停排序" : "上移";
      up.disabled = sortingPaused || index === 0;
      up.addEventListener("click", () => moveEditorSong(song.id, -1));

      const down = document.createElement("button");
      down.type = "button";
      down.className = "row-btn";
      down.dataset.action = "down";
      down.textContent = "↓";
      down.setAttribute("aria-label", `下移：${song.title}`);
      down.title = sortingPaused ? "搜索时暂停排序" : "下移";
      down.disabled = sortingPaused || index === editor.songs.length - 1;
      down.addEventListener("click", () => moveEditorSong(song.id, 1));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "row-btn delete-btn";
      remove.dataset.action = "delete";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `删除：${song.title}`);
      remove.title = "删除歌曲";
      remove.addEventListener("click", () => deleteEditorSong(song.id));

      actions.append(up, down, remove);
      row.append(num, fields, actions);
      fragment.appendChild(row);
    }

    els.editorList.replaceChildren(fragment);

    const total = editor.songs.length;
    els.editorCount.textContent = sortingPaused
      ? `显示 ${visible.length} / 共 ${total} 首`
      : `共 ${total} 首`;
    els.editorEmpty.hidden = visible.length !== 0;
    els.editorEmpty.textContent =
      total === 0
        ? "歌单为空。请添加歌曲或导入 CSV。"
        : "没有匹配的歌曲。";

    if (focus) {
      const row = [...els.editorList.querySelectorAll(".editor-row")].find(
        (item) => item.dataset.songId === String(focus.id),
      );
      const button = row?.querySelector(`[data-action="${focus.action}"]`);
      if (button && !button.disabled) button.focus();
      else row?.querySelector("input")?.focus();
    }
  }

  function updateEditorField(id, field, value) {
    const song = editor.songs.find((item) => item.id === id);
    if (!song) return;
    song[field] = value;
    refreshDirtyState();
  }

  function addEditorSong(titleValue, artistValue) {
    const title = validateEditorText(titleValue, "歌名");
    if (!title.ok) {
      showEditorAlert(title.error);
      els.editorNewTitle.focus();
      return;
    }
    const artist = validateEditorText(artistValue, "歌手");
    if (!artist.ok) {
      showEditorAlert(artist.error);
      els.editorNewArtist.focus();
      return;
    }

    const duplicate = editor.songs.some(
      (song) =>
        normalize(song.title) === normalize(title.value) &&
        normalize(song.artist) === normalize(artist.value),
    );
    if (
      duplicate &&
      !window.confirm("歌单中已有同名同歌手的歌曲，仍要添加吗？")
    ) {
      return;
    }

    editor.songs.push({
      id: editor.tempId--,
      title: title.value,
      artist: artist.value,
    });
    editor.query = "";
    els.editorSearch.value = "";
    clearEditorAlert();
    renderEditor();
    refreshDirtyState();
    els.editorNewTitle.value = "";
    els.editorNewArtist.value = "";
    els.editorNewTitle.focus();
  }

  function deleteEditorSong(id) {
    const song = editor.songs.find((item) => item.id === id);
    if (!song) return;
    if (
      !window.confirm(
        `确定删除「${song.title || "未命名歌曲"}」吗？需要保存后才会生效。`,
      )
    ) {
      return;
    }
    editor.songs = editor.songs.filter((item) => item.id !== id);
    renderEditor();
    refreshDirtyState();
  }

  function moveEditorSong(id, delta) {
    if (editor.query.trim() !== "") return;
    const index = editor.songs.findIndex((song) => song.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= editor.songs.length) return;
    const [song] = editor.songs.splice(index, 1);
    editor.songs.splice(target, 0, song);
    renderEditor({ id, action: delta < 0 ? "up" : "down" });
    refreshDirtyState();
  }

  /* ----------------------------------------------------------------------- */
  /* Editor: API and session                                                 */
  /* ----------------------------------------------------------------------- */

  async function apiRequest(path, { method = "GET", body, auth = true } = {}) {
    if (!WORKER_URL) throw new Error("editor_not_configured");
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && sessionToken) {
      headers.Authorization = `Bearer ${sessionToken}`;
    }
    const response = await fetch(`${WORKER_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
      credentials: "omit",
      mode: "cors",
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { response, data };
  }

  function setLoginError(message = "") {
    els.loginError.textContent = message;
    els.loginError.hidden = message === "";
  }

  function clearLoginError() {
    setLoginError("");
  }

  function syncBodyScroll() {
    document.body.classList.toggle(
      "modal-open",
      els.loginDialog.open || els.editorDialog.open,
    );
  }

  function setLoginLoading(loading) {
    els.loginSubmit.disabled = loading || !WORKER_CONFIGURED;
    els.loginSubmit.textContent = loading ? "登录中…" : "登录";
    els.loginPassword.disabled = loading;
    els.loginToggle.disabled = loading;
  }

  function openLogin(reauth = false, message = "") {
    loginForReauth = reauth;
    els.loginPassword.value = "";
    els.loginPassword.type = "password";
    els.loginToggle.textContent = "显示";
    els.loginToggle.setAttribute("aria-label", "显示密码");
    clearLoginError();
    setLoginLoading(false);

    if (!WORKER_CONFIGURED) {
      setLoginError(
        "编辑服务尚未配置。请先部署 Worker，并在 assets/config.js 中填写地址。",
      );
      els.loginSubmit.disabled = true;
    } else if (message) {
      setLoginError(message);
    }

    if (!els.loginDialog.open) els.loginDialog.showModal();
    syncBodyScroll();
    if (WORKER_CONFIGURED) {
      window.setTimeout(() => els.loginPassword.focus(), 0);
    }
  }

  function closeLogin() {
    loginAttempt += 1;
    if (els.loginDialog.open) els.loginDialog.close();
    els.loginPassword.value = "";
    clearLoginError();
    setLoginLoading(false);
    loginForReauth = false;
    syncBodyScroll();
  }

  function handleSessionExpired(message = "登录已过期，请重新登录。") {
    sessionToken = null;
    setEditorStatus("登录已过期", "expired");
    showEditorAlert(message);
    openLogin(true, message);
  }

  async function fetchEditorSongs() {
    const { response, data } = await apiRequest("/api/editor/songs");
    if (response.status === 401 || response.status === 403) {
      return { expired: true };
    }
    if (
      !response.ok ||
      !data ||
      !Array.isArray(data.songs) ||
      typeof data.sha !== "string"
    ) {
      throw new Error("invalid_editor_response");
    }
    return { expired: false, data };
  }

  /* ----------------------------------------------------------------------- */
  /* Editor: open, close, load                                               */
  /* ----------------------------------------------------------------------- */

  function openEditorDialog() {
    if (!els.editorDialog.open) els.editorDialog.showModal();
    syncBodyScroll();
  }

  async function openEditor() {
    if (!sessionToken) {
      openLogin();
      return;
    }

    editor.open = true;
    editor.conflict = false;
    editor.saving = false;
    editor.query = "";
    editor.songs = [];
    editor.sha = null;
    editor.baseline = "";
    editor.tempId = -1;
    els.editorSearch.value = "";
    els.editorList.replaceChildren();
    els.editorEmpty.hidden = false;
    els.editorEmpty.textContent = "正在载入歌单…";
    els.editorCount.textContent = "正在载入…";
    clearEditorAlert();
    hideConflictPanel();
    setEditorStatus("正在载入…", "saving");
    updateSaveButton();
    openEditorDialog();

    try {
      const result = await fetchEditorSongs();
      if (result.expired) {
        closeEditor(true);
        openLogin(true, "登录已过期，请重新登录。");
        return;
      }
      editor.songs = result.data.songs.map((song) => ({
        id: song.id,
        title: song.title,
        artist: song.artist,
      }));
      editor.sha = result.data.sha;
      editor.baseline = canonicalSongs(editor.songs);
      clearEditorAlert();
      renderEditor();
      setEditorStatus("未修改", "idle");
      updateSaveButton();
      if (Array.isArray(result.data.warnings) && result.data.warnings.length > 0) {
        showEditorAlert(
          `检测到 ${result.data.warnings.length} 组歌名和歌手相同的歌曲，保存不会被阻止，请确认。`,
          "warn",
        );
      }
    } catch {
      setEditorStatus("载入失败", "error");
      showEditorAlert("无法读取歌单，请关闭编辑器后重试。");
    }
  }

  function closeEditor(force = false) {
    if (editor.saving && !force) {
      showEditorAlert("正在保存，请等待完成后再关闭。");
      return;
    }
    if (editor.open && !force && isDirty()) {
      if (!window.confirm("有未保存的修改，确定放弃并退出编辑模式吗？")) {
        return;
      }
    }

    editor.pollToken += 1;
    editor.open = false;
    editor.songs = [];
    editor.sha = null;
    editor.baseline = "";
    editor.query = "";
    editor.saving = false;
    editor.conflict = false;
    sessionToken = null;
    els.editorList.replaceChildren();
    els.editorSearch.value = "";
    els.editorCount.textContent = "";
    els.editorEmpty.hidden = true;
    clearEditorAlert();
    hideConflictPanel();
    setEditorStatus("未修改", "idle");
    els.editorSave.disabled = true;
    els.editorSave.textContent = "保存到 GitHub";
    if (els.loginDialog.open) els.loginDialog.close();
    if (els.editorDialog.open) els.editorDialog.close();
    syncBodyScroll();
  }

  /* ----------------------------------------------------------------------- */
  /* Editor: save, conflict, publishing                                      */
  /* ----------------------------------------------------------------------- */

  function saveErrorMessage(status, data) {
    if (status === 413) return "请求体过大，无法保存。";
    if (status === 422 && Array.isArray(data?.error?.details)) {
      const details = data.error.details
        .slice(0, 3)
        .map((item) => item.message)
        .filter(Boolean);
      if (details.length > 0) return details.join("；");
    }
    if (status === 429) return "保存过于频繁，请稍后再试。";
    if (status === 503) {
      return data?.error?.message || "编辑服务暂时不可用，请稍后重试。";
    }
    return data?.error?.message || "保存失败，请稍后重试。编辑内容仍保留。";
  }

  async function saveEditor() {
    if (!editor.open || editor.saving) return;

    const prepared = prepareEditorSongs();
    if (!prepared.ok) {
      showEditorAlert(prepared.error);
      setEditorStatus("有未保存修改", "dirty");
      return;
    }

    if (editor.sha === null) {
      showEditorAlert("尚未读取远程版本，请重新加载歌单。");
      return;
    }

    editor.songs = prepared.songs;
    editor.conflict = false;
    hideConflictPanel();
    clearEditorAlert();
    renderEditor();
    setSaving(true);
    setEditorStatus("正在保存…", "saving");

    const savedSongs = editor.songs.map((song) => ({ ...song }));

    try {
      const { response, data } = await apiRequest("/api/editor/songs", {
        method: "PUT",
        body: {
          expectedSha: editor.sha,
          songs: savedSongs,
        },
      });

      if (response.status === 401 || response.status === 403) {
        handleSessionExpired("登录已过期，请重新登录后再次保存。");
        return;
      }

      if (response.status === 409) {
        showConflictPanel();
        setEditorStatus("版本冲突", "conflict");
        return;
      }

      if (!response.ok) {
        showEditorAlert(saveErrorMessage(response.status, data));
        setEditorStatus("保存失败", "error");
        return;
      }

      if (typeof data?.contentSha === "string") {
        editor.sha = data.contentSha;
      }
      editor.baseline = canonicalSongs(savedSongs);
      setPublicSongs(savedSongs);

      if (isDirty()) {
        setEditorStatus("有未保存修改", "dirty");
      } else {
        setEditorStatus("GitHub 保存成功", "saved");
      }

      if (Array.isArray(data?.warnings) && data.warnings.length > 0) {
        showEditorAlert(
          `已保存。检测到 ${data.warnings.length} 组歌名和歌手相同的歌曲。`,
          "warn",
        );
      }

      const token = ++editor.pollToken;
      pollPublish(savedSongs, token);
    } catch {
      showEditorAlert("无法连接编辑服务，请检查网络后重试。编辑内容仍保留。");
      setEditorStatus("保存失败", "error");
    } finally {
      setSaving(false);
    }
  }

  async function pollPublish(savedSongs, token) {
    const target = canonicalSongs(savedSongs);

    for (let attempt = 0; attempt < 24; attempt += 1) {
      if (token !== editor.pollToken) return;
      await sleep(attempt === 0 ? 3000 : 5000);
      if (token !== editor.pollToken) return;

      try {
        const response = await fetch(`data/songs.json?v=${Date.now()}`, {
          cache: "no-store",
        });
        if (!response.ok) continue;
        const data = await response.json();
        if (!Array.isArray(data)) continue;
        if (canonicalSongs(data) === target) {
          setPublicSongs(data);
          if (editor.open && !isDirty()) {
            setEditorStatus("网站已更新", "published");
          }
          return;
        }
      } catch {
        // Keep polling until the bounded timeout.
      }
    }

    if (token === editor.pollToken && editor.open && !isDirty()) {
      setEditorStatus("已保存到 GitHub，网站正在更新…", "publishing");
    }
  }

  async function reloadRemote() {
    if (editor.open && isDirty()) {
      if (!window.confirm("重新加载会丢弃当前未保存的编辑，确定吗？")) {
        return;
      }
    }

    try {
      const result = await fetchEditorSongs();
      if (result.expired) {
        handleSessionExpired();
        return;
      }
      editor.songs = result.data.songs.map((song) => ({
        id: song.id,
        title: song.title,
        artist: song.artist,
      }));
      editor.sha = result.data.sha;
      editor.baseline = canonicalSongs(editor.songs);
      editor.conflict = false;
      editor.query = "";
      els.editorSearch.value = "";
      hideConflictPanel();
      clearEditorAlert();
      renderEditor();
      setEditorStatus("未修改", "idle");
      updateSaveButton();
      if (Array.isArray(result.data.warnings) && result.data.warnings.length > 0) {
        showEditorAlert(
          `检测到 ${result.data.warnings.length} 组歌名和歌手相同的歌曲。`,
          "warn",
        );
      }
    } catch {
      showEditorAlert("无法读取远程歌单，请稍后重试。");
      setEditorStatus("载入失败", "error");
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Editor: CSV import/export                                               */
  /* ----------------------------------------------------------------------- */

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function csvEscape(value) {
    const text = String(value ?? "");
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function downloadTimestamp() {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, "0");
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
      now.getHours(),
    )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  }

  function exportSongs(format) {
    const songs = songsForExport();
    const stamp = downloadTimestamp();
    if (format === "json") {
      downloadFile(
        `joy-is-fine-songs-${stamp}.json`,
        `${JSON.stringify(songs, null, 2)}\n`,
        "application/json;charset=utf-8",
      );
      return;
    }
    const lines = [
      "id,title,artist",
      ...songs.map(
        (song) =>
          `${song.id},${csvEscape(song.title)},${csvEscape(song.artist)}`,
      ),
    ];
    downloadFile(
      `joy-is-fine-songs-${stamp}.csv`,
      `\uFEFF${lines.join("\n")}\n`,
      "text/csv;charset=utf-8",
    );
  }

  function parseCsv(text) {
    const source = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (inQuotes) {
        if (char === '"') {
          if (source[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          field += char;
        }
      } else if (char === '"') {
        inQuotes = true;
      } else if (char === ",") {
        row.push(field);
        field = "";
      } else if (char === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else if (char !== "\r") {
        field += char;
      }
    }

    if (inQuotes) throw new Error("CSV 引号未闭合");
    if (field !== "" || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
  }

  function importCsvText(text) {
    const rows = parseCsv(text);
    if (rows.length === 0) throw new Error("CSV 文件为空");

    const header = rows[0].map((cell) => cell.trim().toLowerCase());
    const withId =
      header.length === 3 &&
      header[0] === "id" &&
      header[1] === "title" &&
      header[2] === "artist";
    const withoutId =
      header.length === 2 && header[0] === "title" && header[1] === "artist";
    if (!withId && !withoutId) {
      throw new Error("CSV 表头必须为 id,title,artist 或 title,artist");
    }

    let nextId = 1;
    const songs = [];
    for (let index = 1; index < rows.length; index += 1) {
      const cells = rows[index];
      if (cells.length !== header.length) {
        throw new Error(`CSV 第 ${index + 1} 行的列数不正确`);
      }
      const id = withId ? Number(cells[0].trim()) : nextId++;
      if (withId && (!Number.isSafeInteger(id) || id <= 0)) {
        throw new Error(`CSV 第 ${index + 1} 行的 id 无效`);
      }
      songs.push({
        id,
        title: cells[withId ? 1 : 0],
        artist: cells[withId ? 2 : 1],
      });
    }

    const validated = validateEditorSongs(songs);
    if (!validated.ok) throw new Error(validated.error);

    if (
      !window.confirm(
        "导入 CSV 会替换当前编辑列表（尚未保存），确定继续吗？",
      )
    ) {
      return;
    }

    editor.songs = validated.songs;
    editor.query = "";
    els.editorSearch.value = "";
    clearEditorAlert();
    renderEditor();
    setEditorStatus("已导入 CSV，尚未保存", "dirty");
    updateSaveButton();
    announce(`已导入 ${validated.songs.length} 首歌曲，尚未保存`);
  }

  async function handleImportFile(file) {
    if (!file) return;
    try {
      if (file.size > MAX_EDITOR_FILE_BYTES) {
        throw new Error("CSV 文件过大（上限 512 KB）");
      }
      importCsvText(await file.text());
    } catch (error) {
      showEditorAlert(error instanceof Error ? error.message : "CSV 导入失败");
    } finally {
      els.editorImportFile.value = "";
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Event wiring                                                            */
  /* ----------------------------------------------------------------------- */

  els.search.addEventListener("input", (event) => {
    state.query = event.target.value;
    applyFilters();
  });

  els.search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && els.search.value !== "") {
      state.query = "";
      els.search.value = "";
      applyFilters();
    }
  });

  els.artistFilter.addEventListener("change", (event) => {
    state.artist = event.target.value;
    applyFilters();
  });

  els.clearBtn.addEventListener("click", clearFilters);
  els.emptyClear.addEventListener("click", clearFilters);
  els.randomBtn.addEventListener("click", pickRandom);

  els.editBtn.addEventListener("click", () => {
    if (editor.open) {
      els.editorDialog.focus();
    } else {
      openLogin();
    }
  });

  els.loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!WORKER_CONFIGURED) return;

    const password = els.loginPassword.value;
    if (password === "") {
      setLoginError("请输入密码。");
      els.loginPassword.focus();
      return;
    }

    clearLoginError();
    setLoginLoading(true);
    const attempt = ++loginAttempt;
    try {
      const { response, data } = await apiRequest("/api/login", {
        method: "POST",
        body: { password },
        auth: false,
      });
      if (attempt !== loginAttempt) return;

      if (response.ok && typeof data?.token === "string") {
        sessionToken = data.token;
        const wasReauth = loginForReauth;
        loginForReauth = false;
        closeLogin();
        if (wasReauth && editor.open) {
          setEditorStatus("已重新登录", "idle");
          refreshDirtyState();
        } else {
          await openEditor();
        }
        return;
      }

      if (response.status === 429) {
        setLoginError("尝试次数过多，请稍后再试。");
      } else if (response.status === 503) {
        setLoginError("编辑服务尚未完成配置或暂时不可用。");
      } else {
        setLoginError("密码错误。");
      }
    } catch {
      setLoginError("无法连接编辑服务，请检查网络或 Worker 配置。");
    } finally {
      setLoginLoading(false);
      els.loginPassword.value = "";
      if (sessionToken === null) {
        els.loginPassword.focus();
      }
    }
  });

  els.loginToggle.addEventListener("click", () => {
    const showing = els.loginPassword.type === "text";
    els.loginPassword.type = showing ? "password" : "text";
    els.loginToggle.textContent = showing ? "显示" : "隐藏";
    els.loginToggle.setAttribute(
      "aria-label",
      showing ? "显示密码" : "隐藏密码",
    );
    els.loginPassword.focus();
  });

  els.loginClose.addEventListener("click", closeLogin);
  els.loginCancel.addEventListener("click", closeLogin);

  els.loginDialog.addEventListener("close", () => {
    els.loginPassword.value = "";
    clearLoginError();
    setLoginLoading(false);
    syncBodyScroll();
  });

  els.editorDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeEditor();
  });

  els.editorDialog.addEventListener("close", syncBodyScroll);

  els.editorClose.addEventListener("click", () => closeEditor());
  els.editorCancel.addEventListener("click", () => closeEditor());
  els.editorLogout.addEventListener("click", () => closeEditor());

  els.editorAddForm.addEventListener("submit", (event) => {
    event.preventDefault();
    addEditorSong(els.editorNewTitle.value, els.editorNewArtist.value);
  });

  els.editorSearch.addEventListener("input", (event) => {
    editor.query = event.target.value;
    renderEditor();
  });

  els.editorSave.addEventListener("click", saveEditor);
  els.editorImportBtn.addEventListener("click", () =>
    els.editorImportFile.click(),
  );
  els.editorImportFile.addEventListener("change", () =>
    handleImportFile(els.editorImportFile.files?.[0]),
  );
  els.editorExportJson.addEventListener("click", () => exportSongs("json"));
  els.editorExportCsv.addEventListener("click", () => exportSongs("csv"));
  els.conflictExportJson.addEventListener("click", () => exportSongs("json"));
  els.conflictExportCsv.addEventListener("click", () => exportSongs("csv"));
  els.conflictReload.addEventListener("click", reloadRemote);
  els.conflictDismiss.addEventListener("click", () => {
    editor.conflict = false;
    hideConflictPanel();
    refreshDirtyState();
  });

  window.addEventListener("beforeunload", (event) => {
    if (editor.open && isDirty()) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  if (els.year) {
    els.year.textContent = String(new Date().getFullYear());
  }

  if (els.themeToggle) {
    els.themeToggle.addEventListener("click", () => {
      const next = currentTheme() === "dark" ? "light" : "dark";
      applyTheme(next);
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        // Storage may be unavailable.
      }
    });
  }

  applyTheme(currentTheme());

  loadSongs();
  loadStreamer();
})();
