const TRANSLATE_URL =
  process.env.LIBRETRANSLATE_URL || "https://libretranslate.com/translate";
const API_KEY = process.env.LIBRETRANSLATE_API_KEY || "";
const MAX_CHUNK_LENGTH = 1200;
const LRCLIB_SEARCH_URL = "https://lrclib.net/api/search";
const LRCLIB_GET_URL = "https://lrclib.net/api/get";
const LYRICS_OVH_LOOKUP_URL = "https://api.lyrics.ovh/v1";
const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";

function splitTextByLength(text, maxLength) {
  const lines = text.split("\n");
  const chunks = [];
  let current = "";

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= maxLength) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
    }

    if (line.length <= maxLength) {
      current = line;
      continue;
    }

    let start = 0;
    while (start < line.length) {
      chunks.push(line.slice(start, start + maxLength));
      start += maxLength;
    }
    current = "";
  }

  if (current) {
    chunks.push(current);
  }

  return chunks.length ? chunks : [text];
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    const message = await response.text();
    throw new Error(`Request failed (${response.status}): ${message}`);
  }
  return response.json();
}

async function fetchJsonAllowNotFound(url) {
  const response = await fetch(url);
  const raw = await response.text();

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Request failed (${response.status}): ${raw}`);
  }

  try {
    return JSON.parse(raw);
  } catch (_error) {
    throw new Error("Provider returned invalid JSON.");
  }
}

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreCandidate(track, wantedTitle, wantedArtist) {
  const title = normalizeText(track.trackName || track.title);
  const artist = normalizeText(track.artistName || track.artist);
  let score = 0;

  if (wantedTitle && title === wantedTitle) score += 5;
  if (wantedArtist && artist === wantedArtist) score += 5;
  if (wantedTitle && title.includes(wantedTitle)) score += 2;
  if (wantedArtist && artist.includes(wantedArtist)) score += 2;
  if (track.plainLyrics) score += 1;

  return score;
}

function buildGeniusSearchUrl(title, artist) {
  const query = [title, artist].filter(Boolean).join(" ");
  return `https://genius.com/search?q=${encodeURIComponent(query)}`;
}

function getBestArtworkUrl(item) {
  const raw =
    item.artworkUrl100 || item.artworkUrl60 || item.artworkUrl30 || item.artworkUrl512 || "";
  if (!raw) {
    return "";
  }
  return raw.replace(/\/[0-9]+x[0-9]+bb\./, "/600x600bb.");
}

async function translateChunk(text, source, target) {
  const payload = {
    q: text,
    source,
    target,
    format: "text"
  };

  if (API_KEY) {
    payload.api_key = API_KEY;
  }

  try {
    const response = await fetch(TRANSLATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`Translation provider error (${response.status}): ${message}`);
    }

    const data = await response.json();
    if (!data.translatedText) {
      throw new Error("Translation provider returned an unexpected response.");
    }

    return data.translatedText;
  } catch (primaryError) {
    const googleUrl = new URL("https://translate.googleapis.com/translate_a/single");
    googleUrl.searchParams.set("client", "gtx");
    googleUrl.searchParams.set("sl", source || "auto");
    googleUrl.searchParams.set("tl", target);
    googleUrl.searchParams.set("dt", "t");
    googleUrl.searchParams.set("q", text);

    const fallbackResponse = await fetch(googleUrl);
    if (!fallbackResponse.ok) {
      const message = await fallbackResponse.text();
      throw new Error(
        `${primaryError.message} | Google fallback failed (${fallbackResponse.status}): ${message}`
      );
    }

    const fallbackData = await fallbackResponse.json();
    const translatedText = Array.isArray(fallbackData?.[0])
      ? fallbackData[0].map((part) => part?.[0] || "").join("")
      : "";

    if (!translatedText) {
      throw new Error(`${primaryError.message} | Google fallback returned empty text.`);
    }

    return translatedText;
  }
}

async function searchSongs(query) {
  const url = new URL(LRCLIB_SEARCH_URL);
  url.searchParams.set("q", query);

  const data = await fetchJson(url.toString());
  return Array.isArray(data)
    ? data.slice(0, 10).map((item) => ({
        id: item.id,
        title: item.trackName || "",
        artist: item.artistName || "",
        album: item.albumName || "",
        geniusUrl: buildGeniusSearchUrl(item.trackName || "", item.artistName || "")
      }))
    : [];
}

async function fetchSongCover(title, artist) {
  const query = [title, artist].filter(Boolean).join(" ");
  if (!query) {
    return { coverUrl: "", album: "" };
  }

  const url = new URL(ITUNES_SEARCH_URL);
  url.searchParams.set("term", query);
  url.searchParams.set("entity", "song");
  url.searchParams.set("limit", "1");

  const data = await fetchJsonAllowNotFound(url.toString());
  const item = Array.isArray(data?.results) && data.results.length ? data.results[0] : null;

  if (!item) {
    return { coverUrl: "", album: "" };
  }

  return {
    coverUrl: getBestArtworkUrl(item),
    album: item.collectionName || ""
  };
}

async function fetchLyrics(title, artist, album = "") {
  const wantedTitle = normalizeText(title);
  const wantedArtist = normalizeText(artist);

  const getUrl = new URL(LRCLIB_GET_URL);
  getUrl.searchParams.set("track_name", String(title).trim());
  getUrl.searchParams.set("artist_name", String(artist).trim());
  if (album && String(album).trim()) {
    getUrl.searchParams.set("album_name", String(album).trim());
  }

  const directMatch = await fetchJsonAllowNotFound(getUrl.toString());
  if (directMatch && directMatch.plainLyrics) {
    return { lyrics: directMatch.plainLyrics, source: "lrclib:get" };
  }

  const searchUrl = new URL(LRCLIB_SEARCH_URL);
  searchUrl.searchParams.set("q", `${String(title).trim()} ${String(artist).trim()}`);
  const candidates = await fetchJsonAllowNotFound(searchUrl.toString());

  if (Array.isArray(candidates) && candidates.length) {
    const best = [...candidates]
      .sort(
        (a, b) =>
          scoreCandidate(b, wantedTitle, wantedArtist) -
          scoreCandidate(a, wantedTitle, wantedArtist)
      )
      .find((item) => item.plainLyrics);

    if (best && best.plainLyrics) {
      return { lyrics: best.plainLyrics, source: "lrclib:search" };
    }
  }

  const safeArtist = encodeURIComponent(String(artist).trim());
  const safeTitle = encodeURIComponent(String(title).trim());
  const fallbackUrl = `${LYRICS_OVH_LOOKUP_URL}/${safeArtist}/${safeTitle}`;
  const fallback = await fetchJsonAllowNotFound(fallbackUrl);

  if (fallback && fallback.lyrics) {
    return { lyrics: fallback.lyrics, source: "lyrics.ovh" };
  }

  return { lyrics: "", source: "none" };
}

async function translateLyrics(lyrics, sourceLanguage = "auto", targetLanguage = "en") {
  const source = sourceLanguage || "auto";
  const target = targetLanguage || "en";

  if (source === target) {
    return lyrics;
  }

  const chunks = splitTextByLength(lyrics, MAX_CHUNK_LENGTH);
  const translatedChunks = [];

  for (const chunk of chunks) {
    translatedChunks.push(await translateChunk(chunk, source, target));
  }

  return translatedChunks.join("\n");
}

module.exports = {
  buildGeniusSearchUrl,
  fetchLyrics,
  fetchSongCover,
  searchSongs,
  translateLyrics
};
