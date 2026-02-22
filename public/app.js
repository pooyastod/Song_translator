const form = document.getElementById("translate-form");
const originalOutput = document.getElementById("original-output");
const translatedOutput = document.getElementById("translated-output");
const translateBtn = document.getElementById("translate-btn");
const copyBtn = document.getElementById("copy-btn");
const printBtn = document.getElementById("print-btn");
const sourceSelect = document.getElementById("source-language");
const targetSelect = document.getElementById("target-language");
const searchBtn = document.getElementById("search-btn");
const songQueryInput = document.getElementById("song-query");
const matchList = document.getElementById("match-list");
const searchStatus = document.getElementById("search-status");
const titleInput = document.getElementById("title");
const artistInput = document.getElementById("artist");
const lyricsInput = document.getElementById("lyrics");
const themeToggleBtn = document.getElementById("theme-toggle");
const coverImage = document.getElementById("cover-image");
const coverTitle = document.getElementById("cover-title");
const coverArtist = document.getElementById("cover-artist");

const DEFAULT_COVER = "https://placehold.co/240x240?text=No+Cover";
const THEME_STORAGE_KEY = "song_translator_theme";

let searchDebounceTimer = null;
let searchRequestCounter = 0;
let activeSearchAbortController = null;

const languages = [
  { code: "auto", name: "Auto detect" },
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "nl", name: "Dutch" },
  { code: "tr", name: "Turkish" },
  { code: "fa", name: "Farsi (Persian)" },
  { code: "ar", name: "Arabic" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "ru", name: "Russian" },
  { code: "zh", name: "Chinese (Simplified)" },
  { code: "hi", name: "Hindi" }
];

function fillLanguageSelects() {
  for (const language of languages) {
    const sourceOption = document.createElement("option");
    sourceOption.value = language.code;
    sourceOption.textContent = language.name;
    sourceSelect.append(sourceOption);

    if (language.code !== "auto") {
      const targetOption = document.createElement("option");
      targetOption.value = language.code;
      targetOption.textContent = language.name;
      targetSelect.append(targetOption);
    }
  }

  sourceSelect.value = "auto";
  targetSelect.value = "en";
}

function applyTheme(theme) {
  const resolved = theme === "night" ? "night" : "day";
  document.body.dataset.theme = resolved;
  themeToggleBtn.textContent = resolved === "night" ? "Day Mode" : "Night Mode";
  localStorage.setItem(THEME_STORAGE_KEY, resolved);
}

function initializeTheme() {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  if (saved) {
    applyTheme(saved);
    return;
  }

  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(prefersDark ? "night" : "day");
}

function setSongPreview({ title = "", artist = "", album = "", coverUrl = "" }) {
  coverTitle.textContent = title || "No song selected";
  const subtitleParts = [artist, album].filter(Boolean);
  coverArtist.textContent =
    subtitleParts.join(" | ") || "Search and select a song to load artwork and lyrics.";
  coverImage.src = coverUrl || DEFAULT_COVER;
}

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function setLoading(isLoading) {
  translateBtn.disabled = isLoading;
  translateBtn.textContent = isLoading ? "Translating..." : "Translate";
}

function setSearchLoading(isLoading) {
  searchBtn.disabled = isLoading;
  searchBtn.textContent = isLoading ? "Searching..." : "Search Songs";
}

function setSearchStatus(message) {
  searchStatus.textContent = message;
}

async function readJsonSafely(response) {
  const raw = await response.text();
  try {
    return { data: JSON.parse(raw) };
  } catch (_error) {
    return { data: null };
  }
}

function clearMatches() {
  matchList.innerHTML = "";
}

function createMatchButton(song) {
  const wrapper = document.createElement("div");
  wrapper.className = "match-card";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "match-btn";

  const main = document.createElement("strong");
  main.textContent = `${song.title} - ${song.artist}`;

  const meta = document.createElement("span");
  meta.className = "match-meta";
  meta.textContent = song.album ? `Album: ${song.album}` : "Album unknown";

  button.append(main, meta);
  button.addEventListener("click", () => fillLyricsFromMatch(song));
  wrapper.append(button);

  if (song.geniusUrl) {
    const geniusLink = document.createElement("a");
    geniusLink.href = song.geniusUrl;
    geniusLink.target = "_blank";
    geniusLink.rel = "noopener noreferrer";
    geniusLink.className = "genius-link";
    geniusLink.textContent = "Open on Genius";
    wrapper.append(geniusLink);
  }

  return wrapper;
}

function renderMatches(matches) {
  clearMatches();
  if (!matches.length) {
    setSearchStatus("No matches found.");
    return;
  }

  setSearchStatus(`Found ${matches.length} probable matches.`);

  for (const song of matches) {
    const item = document.createElement("li");
    item.append(createMatchButton(song));
    matchList.append(item);
  }
}

async function searchSongs() {
  const query = songQueryInput.value.trim();
  if (!query) {
    setSearchStatus("Enter a song name or artist.");
    clearMatches();
    return;
  }

  if (activeSearchAbortController) {
    activeSearchAbortController.abort();
  }
  activeSearchAbortController = new AbortController();
  const requestId = ++searchRequestCounter;

  setSearchLoading(true);
  setSearchStatus("Searching songs...");

  try {
    const response = await fetch(`/api/song-search?q=${encodeURIComponent(query)}`, {
      signal: activeSearchAbortController.signal
    });
    const { data } = await readJsonSafely(response);

    if (requestId !== searchRequestCounter) {
      return;
    }

    if (!data) {
      throw new Error(
        "Search API returned non-JSON (likely wrong server or backend not restarted)."
      );
    }
    if (!response.ok) {
      throw new Error(data.error || "Search failed.");
    }

    renderMatches(data.matches || []);
  } catch (error) {
    if (error.name === "AbortError" || requestId !== searchRequestCounter) {
      return;
    }
    setSearchStatus(`Error: ${error.message}`);
  } finally {
    if (requestId === searchRequestCounter) {
      setSearchLoading(false);
    }
  }
}

function scheduleRealtimeSearch() {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
  }

  const query = songQueryInput.value.trim();
  if (!query) {
    setSearchStatus("");
    clearMatches();
    if (activeSearchAbortController) {
      activeSearchAbortController.abort();
      activeSearchAbortController = null;
    }
    return;
  }

  if (query.length < 2) {
    setSearchStatus("Keep typing to see suggestions...");
    clearMatches();
    return;
  }

  searchDebounceTimer = setTimeout(() => {
    searchSongs();
  }, 280);
}

async function fetchCover(song) {
  const params = new URLSearchParams({
    title: song.title || "",
    artist: song.artist || ""
  });
  const response = await fetch(`/api/song-cover?${params.toString()}`);
  const { data } = await readJsonSafely(response);
  if (!data || !response.ok) {
    return { coverUrl: "", album: song.album || "" };
  }
  return { coverUrl: data.coverUrl || "", album: data.album || song.album || "" };
}

async function fillLyricsFromMatch(song) {
  titleInput.value = song.title;
  artistInput.value = song.artist;
  lyricsInput.value = "";
  originalOutput.textContent = "Original lyrics will appear here.";
  translatedOutput.textContent = "Translated lyrics will appear here.";
  setSongPreview({ title: song.title, artist: song.artist, album: song.album, coverUrl: "" });
  setSearchStatus(`Loading lyrics for "${song.title}"...`);

  try {
    const [lyricsResponse, coverResult] = await Promise.all([
      fetch("/api/fetch-lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: song.title,
          artist: song.artist,
          album: song.album || ""
        })
      }),
      fetchCover(song)
    ]);

    const { data } = await readJsonSafely(lyricsResponse);
    if (!data) {
      throw new Error(
        "Lyrics API returned non-JSON (likely wrong server or backend not restarted)."
      );
    }
    if (!lyricsResponse.ok) {
      throw new Error(data.error || "Lyrics fetch failed.");
    }

    lyricsInput.value = data.lyrics || "";
    originalOutput.textContent = data.lyrics || "No lyrics found for this song.";
    translatedOutput.textContent = "Translated lyrics will appear here.";
    setSongPreview({
      title: song.title,
      artist: song.artist,
      album: coverResult.album || song.album,
      coverUrl: coverResult.coverUrl
    });

    setSearchStatus(
      data.lyrics ? `Loaded lyrics for "${song.title}".` : `No lyrics found for "${song.title}".`
    );
  } catch (error) {
    setSearchStatus(`Error loading lyrics: ${error.message}`);
  }
}

searchBtn.addEventListener("click", searchSongs);
songQueryInput.addEventListener("input", scheduleRealtimeSearch);
songQueryInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
    }
    searchSongs();
  }
});

themeToggleBtn.addEventListener("click", () => {
  const next = document.body.dataset.theme === "night" ? "day" : "night";
  applyTheme(next);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setLoading(true);
  originalOutput.textContent = lyricsInput.value || "Original lyrics will appear here.";
  translatedOutput.textContent = "Translating...";

  const payload = {
    title: titleInput.value.trim(),
    artist: artistInput.value.trim(),
    sourceLanguage: sourceSelect.value,
    targetLanguage: targetSelect.value,
    lyrics: lyricsInput.value
  };

  try {
    const response = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const { data } = await readJsonSafely(response);

    if (!data) {
      throw new Error(
        "Translate API returned non-JSON (likely wrong server or backend not restarted)."
      );
    }
    if (!response.ok) {
      throw new Error(
        data.details
          ? `${data.error || "Unexpected translation error."} (${data.details})`
          : data.error || "Unexpected translation error."
      );
    }

    translatedOutput.textContent = data.translatedLyrics || "";

    if (!coverImage.src || coverImage.src.includes("No+Cover")) {
      const coverInfo = await fetchCover({ title: payload.title, artist: payload.artist });
      setSongPreview({
        title: payload.title,
        artist: payload.artist,
        album: coverInfo.album,
        coverUrl: coverInfo.coverUrl
      });
    }
  } catch (error) {
    translatedOutput.textContent = `Error: ${error.message}`;
  } finally {
    setLoading(false);
  }
});

copyBtn.addEventListener("click", async () => {
  const text = translatedOutput.textContent || "";
  if (!text.trim()) {
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
    copyBtn.textContent = "Copied";
    setTimeout(() => {
      copyBtn.textContent = "Copy";
    }, 1200);
  } catch (_error) {
    copyBtn.textContent = "Copy failed";
    setTimeout(() => {
      copyBtn.textContent = "Copy";
    }, 1200);
  }
});

printBtn.addEventListener("click", () => {
  const songTitle = titleInput.value.trim() || coverTitle.textContent || "Unknown Song";
  const artist = artistInput.value.trim() || coverArtist.textContent || "";
  const coverSrc = coverImage.src || DEFAULT_COVER;
  const originalLyrics = originalOutput.textContent?.trim() || lyricsInput.value.trim();
  const translatedLyrics = translatedOutput.textContent?.trim();

  if (!originalLyrics) {
    translatedOutput.textContent = "Add lyrics first, then export to PDF.";
    return;
  }

  const printWindow = window.open("", "_blank", "width=1100,height=800");
  if (!printWindow) {
    translatedOutput.textContent = "Pop-up blocked. Allow pop-ups to export PDF.";
    return;
  }

  const doc = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(songTitle)} - Lyrics PDF</title>
  <style>
    body {
      font-family: "Avenir Next", "Segoe UI", sans-serif;
      margin: 24px;
      color: #101a2a;
    }
    .top {
      display: grid;
      grid-template-columns: 120px 1fr;
      gap: 16px;
      align-items: center;
      margin-bottom: 16px;
      border-bottom: 2px solid #e3ebf5;
      padding-bottom: 12px;
    }
    .cover {
      width: 120px;
      height: 120px;
      object-fit: cover;
      border-radius: 10px;
      border: 1px solid #d4deeb;
    }
    .meta h1 {
      margin: 0;
      font-size: 24px;
    }
    .meta p {
      margin: 6px 0 0;
      color: #3d5471;
      font-size: 14px;
    }
    .cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-top: 12px;
    }
    .card {
      border: 1px solid #d9e3ef;
      border-radius: 10px;
      padding: 12px;
      min-height: 400px;
      background: #f9fbff;
    }
    .card h2 {
      margin: 0 0 8px;
      font-size: 16px;
      color: #264261;
    }
    .lyrics {
      margin: 0;
      white-space: pre-wrap;
      line-height: 1.4;
      font-size: 13px;
    }
    @media print {
      body { margin: 10mm; }
    }
  </style>
</head>
<body>
  <section class="top">
    <img class="cover" src="${escapeHtml(coverSrc)}" alt="Song cover" />
    <div class="meta">
      <h1>${escapeHtml(songTitle)}</h1>
      <p>${escapeHtml(artist)}</p>
    </div>
  </section>
  <section class="cols">
    <article class="card">
      <h2>Original Lyrics</h2>
      <pre class="lyrics">${escapeHtml(originalLyrics)}</pre>
    </article>
    <article class="card">
      <h2>Translated Lyrics</h2>
      <pre class="lyrics">${escapeHtml(translatedLyrics || "No translation yet.")}</pre>
    </article>
  </section>
  <script>
    window.onload = () => {
      window.print();
      window.onafterprint = () => window.close();
    };
  </script>
</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(doc);
  printWindow.document.close();
});

fillLanguageSelects();
initializeTheme();
