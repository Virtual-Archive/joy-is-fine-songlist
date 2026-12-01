// Joy_is_fine song list - no dependencies, no network calls beyond local data.
(() => {
  "use strict";

  const state = {
    songs: [],
    filtered: [],
    query: "",
    artist: "",
    lastRandomId: null,
    randomSong: null,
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
    loadState: document.getElementById("load-state"),
    emptyState: document.getElementById("empty-state"),
    liveStatus: document.getElementById("live-status"),
    year: document.getElementById("year"),
  };

  const copyTimers = new WeakMap();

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

  function buildArtistOptions() {
    const seen = new Set();
    const fragment = document.createDocumentFragment();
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
    els.artistFilter.appendChild(fragment);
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
      num.textContent = String(song.id).padStart(2, "0");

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

      const valid =
        Array.isArray(data) &&
        data.length > 0 &&
        data.every(
          (song) =>
            song &&
            Number.isInteger(song.id) &&
            typeof song.title === "string" &&
            typeof song.artist === "string"
        );
      if (!valid) throw new Error("Invalid song data");

      state.songs = data;
      buildArtistOptions();
      applyFilters();
    } catch (error) {
      console.error(error);
      els.loadState.textContent = "歌单加载失败，请刷新页面重试。";
      els.loadState.classList.add("is-error");
      els.count.textContent = "加载失败";
    }
  }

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

  if (els.year) {
    els.year.textContent = String(new Date().getFullYear());
  }

  loadSongs();
})();
