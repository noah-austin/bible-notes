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

## Commentary library

Each chapter has a Commentary tab, and tapping a verse number shows commentary on that verse.
Open **Books > Commentary library** to import free commentaries (Tyndale Open Study Notes, Matthew Henry,
JFB, Barnes, Keil & Delitzsch, Gill, Clarke, Calvin). They come from the Free Use Bible API
(bible.helloao.org) and import on the server in about a minute each.

API (session cookie or `Authorization: Bearer $API_TOKEN`):

- `GET /api/library`: loaded commentaries, the import catalog and the current import job
- `POST /api/library/import/:slug`: start importing a catalog commentary
- `GET /api/commentary/:book/:ch?v=&ve=`: commentary on a chapter or verse range
- `PUT /api/commentaries/:slug` with `{title, author, short, tradition, year, license, sort}`: create or update one
- `POST /api/commentaries/:slug/entries` with `{entries: [{book, chapter, vs, ve, heading, body}], replace}`
- `DELETE /api/commentaries/:slug`

## Field Guide

Darash reads the Gospel Field Guide's content from the Evangelism repo every 30 minutes and shows Answers,
Convictions, gospel paths and Reasons to Believe under the verses they cite (`fieldguide.js`, `/api/fg/...`).
Set `FIELD_GUIDE_URL` to the Field Guide's address for "Open there" links.

## Reading and connections

Each chapter opens on **Read**: the English text (Berean Standard Bible, public domain, in `english/`, built by
`tools/build_english.py`) with every verse you have a note on shaded gold and counted, Field Guide pages counted in
teal, and your notes shown right under the verses they belong to (toggle "Notes in text"). Tap a verse for its text,
your notes, Field Guide pages, cross-references (Treasury of Scripture Knowledge, once imported) and commentary.

A word search is a topic search: your notes (words and tags), Field Guide pages (full text), key verses the topic
keeps returning to (from your notes and the Field Guide, with their text), and commentary.
Each note page shows the passage text, other notes on the same verses, Field Guide pages on those verses and on
the same topic, and notes sharing a tag.

- `GET /api/read/:book/:ch`: text, notes, verse-to-note map, Field Guide pages and counts
- `GET /api/text/:book/:ch?v=&ve=`: verse text
- `GET /api/notes/:id/connected`
