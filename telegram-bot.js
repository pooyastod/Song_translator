const TelegramBot = require("node-telegram-bot-api");
const PDFDocument = require("pdfkit");
const fs = require("fs");
const {
  fetchLyrics,
  fetchSongCover,
  searchSongs,
  translateLyrics
} = require("./lib/song-logic");

let reshapePersian = (text) => String(text || "");
try {
  const reshaper = require("arabic-persian-reshaper");
  if (typeof reshaper === "function") {
    reshapePersian = reshaper;
  } else if (typeof reshaper?.convertArabic === "function") {
    reshapePersian = reshaper.convertArabic;
  } else if (typeof reshaper?.PersianShaper?.convertArabic === "function") {
    reshapePersian = reshaper.PersianShaper.convertArabic;
  } else if (typeof reshaper?.reshape === "function") {
    reshapePersian = reshaper.reshape;
  }
} catch (_error) {
}

const token = process.env.TELEGRAM_BOT_TOKEN || "";
if (!token || token === "your_token") {
  console.error("Missing or placeholder TELEGRAM_BOT_TOKEN.");
  process.exit(1);
}

const bot = new TelegramBot(token, { polling: true });
const sessions = new Map();

const LANGUAGE_CODES = [
  "en",
  "es",
  "fr",
  "de",
  "it",
  "pt",
  "nl",
  "tr",
  "fa",
  "ar",
  "ja",
  "ko",
  "ru",
  "zh",
  "hi"
];

function getSession(chatId) {
  if (!sessions.has(chatId)) {
    sessions.set(chatId, {
      matches: [],
      selectedSong: null,
      lyrics: "",
      translatedLyrics: "",
      targetLanguage: "en"
    });
  }
  return sessions.get(chatId);
}

async function safeAnswerCallbackQuery(callbackQueryId) {
  try {
    await bot.answerCallbackQuery(callbackQueryId);
  } catch (_error) {
  }
}

function escapeMd(text) {
  return String(text || "").replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, "\\$1");
}

function splitLongText(text, maxLength = 3800) {
  const chunks = [];
  let remaining = text || "";
  while (remaining.length > maxLength) {
    chunks.push(remaining.slice(0, maxLength));
    remaining = remaining.slice(maxLength);
  }
  if (remaining) {
    chunks.push(remaining);
  }
  return chunks.length ? chunks : [""];
}

function hasRtlText(text) {
  return /[\u0590-\u08FF]/.test(String(text || ""));
}

function prepareRtlTextForPdf(text) {
  return String(text || "")
    .split("\n")
    .map((line) => {
      let out = line;
      try {
        out = reshapePersian(out);
      } catch (_error) {
      }
      return out;
    })
    .join("\n");
}

function resolvePdfFontPath() {
  const candidates = [
    process.env.TELEGRAM_PDF_FONT_PATH || "",
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    "/System/Library/Fonts/Supplemental/Devanagari Sangam MN.ttc",
    "/System/Library/Fonts/Supplemental/Geeza Pro.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
  ].filter(Boolean);

  for (const fontPath of candidates) {
    try {
      if (fs.existsSync(fontPath)) {
        return fontPath;
      }
    } catch (_error) {
    }
  }

  return "";
}

async function sendLongText(chatId, text, options = {}) {
  const chunks = splitLongText(text);
  for (const chunk of chunks) {
    await bot.sendMessage(chatId, chunk, options);
  }
}

function createPdfBuffer({ title, artist, album, coverUrl, originalLyrics, translatedLyrics }) {
  return new Promise(async (resolve, reject) => {
    const doc = new PDFDocument({ margin: 42 });
    const buffers = [];
    const fontPath = resolvePdfFontPath();
    const rtlContent = hasRtlText(`${title}\n${artist}\n${originalLyrics}\n${translatedLyrics}`);
    const align = rtlContent ? "right" : "left";
    const pdfTitle = rtlContent ? prepareRtlTextForPdf(title) : title;
    const pdfArtist = rtlContent ? prepareRtlTextForPdf(artist) : artist;
    const pdfAlbum = rtlContent ? prepareRtlTextForPdf(album) : album;
    const pdfOriginal = rtlContent
      ? prepareRtlTextForPdf(originalLyrics)
      : originalLyrics;
    const pdfTranslated = rtlContent
      ? prepareRtlTextForPdf(translatedLyrics)
      : translatedLyrics;

    doc.on("data", (chunk) => buffers.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(buffers)));
    doc.on("error", reject);

    if (fontPath) {
      doc.font(fontPath);
    }

    doc.fontSize(22).text(pdfTitle || "Unknown Song", { align });
    if (pdfArtist || pdfAlbum) {
      doc.moveDown(0.3);
      doc
        .fontSize(11)
        .fillColor("#4a5872")
        .text([pdfArtist, pdfAlbum].filter(Boolean).join(" | "), { align });
      doc.fillColor("#000000");
    }

    if (coverUrl) {
      try {
        const response = await fetch(coverUrl);
        if (response.ok) {
          const imageBuffer = Buffer.from(await response.arrayBuffer());
          doc.moveDown(0.6);
          doc.image(imageBuffer, { fit: [130, 130] });
        }
      } catch (_error) {
      }
    }

    doc.moveDown(0.8);
    doc.fontSize(13).text("Original Lyrics", { underline: true, align });
    doc.moveDown(0.3);
    doc.fontSize(10).text(pdfOriginal || "No lyrics available.", { align });

    doc.addPage();
    if (fontPath) {
      doc.font(fontPath);
    }
    doc.fontSize(13).text("Translated Lyrics", { underline: true, align });
    doc.moveDown(0.3);
    doc.fontSize(10).text(pdfTranslated || "No translation available.", { align });

    doc.end();
  });
}

async function handleSongSelection(chatId, index) {
  const session = getSession(chatId);
  const song = session.matches[index];
  if (!song) {
    await bot.sendMessage(chatId, "Song selection expired. Run /search again.");
    return;
  }

  session.selectedSong = song;
  await bot.sendMessage(chatId, `Loading lyrics for "${song.title}"...`);

  try {
    const [lyricsResult, cover] = await Promise.all([
      fetchLyrics(song.title, song.artist, song.album || ""),
      fetchSongCover(song.title, song.artist)
    ]);

    session.lyrics = lyricsResult.lyrics || "";
    session.translatedLyrics = "";

    const captionLines = [
      `*${escapeMd(song.title)}*`,
      `${escapeMd(song.artist)}${cover.album ? ` \\| ${escapeMd(cover.album)}` : ""}`,
      `Source: ${escapeMd(lyricsResult.source || "unknown")}`,
      `[Open on Genius](${song.geniusUrl})`
    ];

    if (cover.coverUrl) {
      await bot.sendPhoto(chatId, cover.coverUrl, {
        caption: captionLines.join("\n"),
        parse_mode: "MarkdownV2"
      });
    } else {
      await bot.sendMessage(chatId, captionLines.join("\n"), {
        parse_mode: "MarkdownV2",
        disable_web_page_preview: true
      });
    }

    if (session.lyrics) {
      await sendLongText(chatId, `Original Lyrics:\n\n${session.lyrics}`);
      await bot.sendMessage(
        chatId,
        "Use /translate <lang> to translate (example: /translate fa). Then use /pdf to export."
      );
    } else {
      await bot.sendMessage(chatId, "No lyrics found for this song.");
    }
  } catch (error) {
    await bot.sendMessage(chatId, `Failed to load song: ${error.message}`);
  }
}

bot.onText(/^\/start$/, async (msg) => {
  await bot.sendMessage(
    msg.chat.id,
    "Song Translator Bot\n\nCommands:\n/search <song or artist>\n/pick <number>\n/translate <lang>\n/pdf\n/languages"
  );
});

bot.onText(/^\/languages$/, async (msg) => {
  await bot.sendMessage(msg.chat.id, `Supported language codes:\n${LANGUAGE_CODES.join(", ")}`);
});

bot.onText(/^\/search(?:\s+(.+))?$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const query = (match?.[1] || "").trim();
  if (!query) {
    await bot.sendMessage(chatId, "Usage: /search <song name or artist>");
    return;
  }

  await bot.sendMessage(chatId, `Searching: ${query}`);

  try {
    const matches = await searchSongs(query);
    const session = getSession(chatId);
    session.matches = matches;

    if (!matches.length) {
      await bot.sendMessage(chatId, "No matches found.");
      return;
    }

    const keyboard = matches.slice(0, 8).map((song, index) => [
      {
        text: `${index + 1}. ${song.title} - ${song.artist}`.slice(0, 60),
        callback_data: `pick:${index}`
      }
    ]);

    await bot.sendMessage(chatId, "Choose a match:", {
      reply_markup: { inline_keyboard: keyboard }
    });

    const plainList = matches
      .slice(0, 8)
      .map((song, index) => `${index + 1}. ${song.title} - ${song.artist}`)
      .join("\n");
    await bot.sendMessage(
      chatId,
      `If tapping buttons does not work, use /pick <number>:\n${plainList}`
    );
  } catch (error) {
    await bot.sendMessage(chatId, `Search failed: ${error.message}`);
  }
});

bot.on("callback_query", async (query) => {
  const chatId = query.message?.chat?.id ?? query.from?.id;
  await safeAnswerCallbackQuery(query.id);

  if (!chatId) {
    return;
  }

  try {
    console.log("callback_query:", { chatId, data: query.data });

    if (!query.data) {
      await bot.sendMessage(chatId, "Invalid selection. Please run /search again.");
      return;
    }

    if (query.data.startsWith("pick:")) {
      const idx = Number(query.data.split(":")[1] || "-1");
      await bot.sendMessage(chatId, "Selecting song...");
      await handleSongSelection(chatId, idx);
    }
  } catch (error) {
    console.error("Callback query handling error:", error);
    await bot.sendMessage(
      chatId,
      "Something went wrong while selecting this song. Try /search again."
    );
  }
});

bot.onText(/^\/pick(?:\s+(\d+))?$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const raw = match?.[1] || "";
  const index = Number(raw) - 1;
  const session = getSession(chatId);

  if (!raw || !Number.isInteger(index) || index < 0) {
    await bot.sendMessage(chatId, "Usage: /pick <number>");
    return;
  }

  if (!session.matches.length) {
    await bot.sendMessage(chatId, "No active search results. Run /search first.");
    return;
  }

  await bot.sendMessage(chatId, "Selecting song...");
  await handleSongSelection(chatId, index);
});

bot.on("polling_error", (error) => {
  console.error("Polling error:", error?.message || error);
});

bot.on("webhook_error", (error) => {
  console.error("Webhook error:", error?.message || error);
});

bot.onText(/^\/translate(?:\s+([a-z]{2}))?$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const lang = (match?.[1] || "").toLowerCase();
  const session = getSession(chatId);

  if (!session.lyrics) {
    await bot.sendMessage(chatId, "No loaded lyrics. Use /search and select a song first.");
    return;
  }

  if (!LANGUAGE_CODES.includes(lang)) {
    await bot.sendMessage(chatId, "Invalid language code. Use /languages.");
    return;
  }

  await bot.sendMessage(chatId, `Translating to ${lang}...`);
  try {
    const translated = await translateLyrics(session.lyrics, "auto", lang);
    session.translatedLyrics = translated;
    session.targetLanguage = lang;
    await sendLongText(chatId, `Translated Lyrics (${lang}):\n\n${translated}`);
  } catch (error) {
    await bot.sendMessage(chatId, `Translation failed: ${error.message}`);
  }
});

bot.onText(/^\/pdf$/, async (msg) => {
  const chatId = msg.chat.id;
  const session = getSession(chatId);
  const song = session.selectedSong;

  if (!song || !session.lyrics) {
    await bot.sendMessage(chatId, "No selected song with lyrics. Use /search first.");
    return;
  }

  await bot.sendMessage(chatId, "Generating PDF...");

  try {
    const cover = await fetchSongCover(song.title, song.artist);
    const pdfBuffer = await createPdfBuffer({
      title: song.title,
      artist: song.artist,
      album: cover.album || song.album || "",
      coverUrl: cover.coverUrl || "",
      originalLyrics: session.lyrics,
      translatedLyrics: session.translatedLyrics
    });

    await bot.sendDocument(
      chatId,
      pdfBuffer,
      {
        caption: `${song.title} - Lyrics PDF`
      },
      {
        filename: `${song.title.replace(/[^\w.-]+/g, "_")}_lyrics.pdf`,
        contentType: "application/pdf"
      }
    );
  } catch (error) {
    await bot.sendMessage(chatId, `PDF export failed: ${error.message}`);
  }
});

console.log("Telegram bot is running...");
