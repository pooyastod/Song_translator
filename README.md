# Song Translator

A simple web app for translating song lyrics while preserving line breaks.

## Features

- Search songs and show probable matches.
- Select a match to auto-fetch lyrics.
- Open the matched song on Genius.
- Show original lyrics on the left and translated lyrics on the right.
- Display song cover artwork when a track is selected.
- Toggle between day and night mode.
- Export a print-ready PDF with song title, cover art, and lyrics.
- Telegram bot that reuses the same logic for search, lyrics, translation, cover, and PDF.
- Paste any song lyrics.
- Choose source and target languages.
- Translate long lyrics with automatic chunking.
- Copy translated output to clipboard.

## Requirements

- Node.js 18+

## Setup

```bash
npm install
npm start
```

Open `http://localhost:3000`.

## Telegram bot setup

1. Create a bot with [@BotFather](https://t.me/BotFather) and get `TELEGRAM_BOT_TOKEN`.
2. Set env var and run:

```bash
TELEGRAM_BOT_TOKEN=your_token npm run bot
```

If you just pulled the latest changes, run `npm install` first to get PDF RTL dependencies.
Use your real BotFather token, not the literal string `your_token`.

Telegram commands:

- `/start`
- `/search <song or artist>`
- `/pick <number>` (fallback if inline buttons do not work)
- `/languages`
- `/translate <lang>`
- `/pdf`

## Optional environment variables

- `PORT` (default: `3000`)
- `LIBRETRANSLATE_URL` (default: `https://libretranslate.com/translate`)
- `LIBRETRANSLATE_API_KEY` (optional)
- `TELEGRAM_BOT_TOKEN` (required to run bot)
- `TELEGRAM_PDF_FONT_PATH` (optional but recommended for Farsi/Arabic PDF rendering, e.g. a Unicode TTF)

Example:

```bash
PORT=4000 LIBRETRANSLATE_URL=https://your-provider/translate npm start
```

## Notes

- Song search is powered by LRCLIB.
- Lyrics lookup uses LRCLIB first, with lyrics.ovh as fallback.
- Cover artwork is fetched from iTunes Search API.
- This app sends lyrics to your configured translation provider.
- Free public providers may rate-limit requests.
