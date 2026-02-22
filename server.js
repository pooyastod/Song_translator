const express = require("express");
const path = require("path");
const {
  fetchLyrics,
  fetchSongCover,
  searchSongs,
  translateLyrics
} = require("./lib/song-logic");

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/song-search", async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!query) {
    return res.status(400).json({ error: "Query is required." });
  }

  try {
    const matches = await searchSongs(query);
    return res.json({ matches });
  } catch (error) {
    return res.status(502).json({
      error: "Unable to search songs right now.",
      details: error.message
    });
  }
});

app.get("/api/song-cover", async (req, res) => {
  const title = typeof req.query.title === "string" ? req.query.title.trim() : "";
  const artist = typeof req.query.artist === "string" ? req.query.artist.trim() : "";

  if (!title && !artist) {
    return res.status(400).json({ error: "Song title or artist is required." });
  }

  try {
    const cover = await fetchSongCover(title, artist);
    return res.json(cover);
  } catch (error) {
    return res.status(502).json({
      error: "Unable to fetch cover artwork right now.",
      details: error.message
    });
  }
});

app.post("/api/fetch-lyrics", async (req, res) => {
  const { title, artist, album } = req.body || {};
  if (!title || !artist) {
    return res.status(400).json({ error: "Song title and artist are required." });
  }

  try {
    const result = await fetchLyrics(title, artist, album || "");
    return res.json(result);
  } catch (error) {
    return res.status(502).json({
      error: "Unable to fetch lyrics for this song.",
      details: error.message
    });
  }
});

app.post("/api/translate", async (req, res) => {
  const { lyrics, sourceLanguage, targetLanguage, title, artist } = req.body || {};

  if (!lyrics || typeof lyrics !== "string" || !lyrics.trim()) {
    return res.status(400).json({ error: "Lyrics are required." });
  }

  try {
    const translatedLyrics = await translateLyrics(lyrics, sourceLanguage, targetLanguage);
    return res.json({
      title: title || "",
      artist: artist || "",
      translatedLyrics
    });
  } catch (error) {
    return res.status(502).json({
      error:
        "Unable to translate right now. Check provider settings or try again in a moment.",
      details: error.message
    });
  }
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.use("/api", (_req, res) => {
  res.status(404).json({
    error:
      "API route not found. Ensure you are running the latest backend with `npm start` from the project root."
  });
});

app.listen(port, () => {
  console.log(`Song translator app running at http://localhost:${port}`);
});
