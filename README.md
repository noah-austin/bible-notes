# Darash

Named for the Hebrew *darash*, "to study" (Ezra 7:10: "Ezra had set his heart to study the law of the LORD and to practice it, and to teach His statutes and ordinances in Israel.").

A personal Bible study notebook with verse-aware search. Write notes freely; every reference you type
("Rom 8:28", "Matthew 8-10", "Ps 23", "1 Cor 15:3-4") is filed under those verses automatically.
Search a verse, chapter or passage and every note that touches it comes up.

## Features

- **Passage + notes.** Each note has a main passage, an optional title, a source (Personal study,
  Saturday Precept, Life group, Sermon, Ready Men, Other), tags and free text.
- **Verse search.** `Rom 8:28` finds notes on that verse, on ranges that include it, and on the whole chapter.
  `Romans 8` finds everything in the chapter; `Matthew 8-10` spans chapters; plain words do full-text search.
- **Books and chapters.** Browse by book; each chapter page lists its notes in verse order with a link to
  read the chapter (NASB 1995) on Bible Gateway.
- **Formatting.** `- ` bullets, `# ` headings, `> ` quotes, `**bold**`, `*italic*`. References become links.
- **Export.** `/api/export.json` and `/api/export.md` download everything.

## Running

Needs Node 20+ and Postgres.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `APP_PASSWORD` | The password for signing in |
| `API_TOKEN` | Bearer token for scripted access (Claude) |
| `SESSION_SECRET` | Optional; derived from the two above if unset |

```
npm install
DATABASE_URL=postgres://... APP_PASSWORD=... API_TOKEN=... npm start
```

Tables are created on startup. Hosted on Railway (deploys on push to `main`).

## API

All routes need the session cookie or `Authorization: Bearer $API_TOKEN`.

| Method | Path | |
|---|---|---|
| GET | `/api/notes?q=&source=&tag=` | Search (verse or words); no `q` = recent notes |
| GET | `/api/notes/:id` | One note |
| POST | `/api/notes` | Create `{passage, title, body, source, tags}` |
| POST | `/api/notes/bulk` | Create many `{notes: [...]}` |
| PUT | `/api/notes/:id` | Update (only the fields sent) |
| DELETE | `/api/notes/:id` | Delete |
| GET | `/api/chapter/:book/:ch` | Notes for a chapter (book is 1-66) |
| GET | `/api/book/:book` | Note counts per chapter |
| GET | `/api/meta` | Sources, books, tags, counts |
| POST | `/api/reindex` | Recompute every note's references |
| GET | `/api/export.json`, `/api/export.md` | Download everything |

## Tests

`node test/refs.test.js` (parser) and `BASE=... API_TOKEN=... node test/api.test.js` (against a running server
with an empty database).
