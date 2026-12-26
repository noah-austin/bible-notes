# Notes for Claude

- This is Darash, Noah's personal Bible study app (Hebrew darash, "to study," Ezra 7:10). The code is public; the notes live only in the Railway Postgres
  database. Never put note content, the password or the API token in the repo.
- Reference parsing lives in `public/refs.js` and is shared by the server and browser. If you change it, run
  `node test/refs.test.js`, then call `POST /api/reindex` on the live app so stored references are recomputed.
- Adding notes for Noah (e.g. transcribed photos of his handwritten Bible notes): use `POST /api/notes/bulk`
  with one note per passage. Put the main verses in `passage`, keep his wording, and set `source` and `tags`.
- No emojis or decorative symbols anywhere. Visual style matches his Evangelism site: cream background,
  navy top bar, gold accents.
- Translation is NASB 1995: "Read" links open Bible Gateway in NASB1995. Full NASB text in the app waits on Lockman permission (requested Dec 2026).
- Field Guide connection (`fieldguide.js`): Darash reads the Evangelism repo's data files from raw.githubusercontent.com
  every 30 minutes and files Answers, Convictions, gospel paths and Reasons to Believe under the verses they cite.
  It is read-only; edit content in the Evangelism repo. Set `FIELD_GUIDE_URL` on Railway to the Field Guide's live
  address so "Open there" links work.
- Commentary library: tables `commentaries` and `commentary_entries` (book, chapter, vs, ve; vs NULL = chapter
  introduction). Free commentaries are imported on the server from bible.helloao.org (`commentary_import.js`,
  Library page, POST /api/library/import/:slug). Commentaries the user owns (MacArthur, BKC, etc.) are added through
  PUT /api/commentaries/:slug and POST /api/commentaries/:slug/entries. Their text is copyrighted: it lives only in
  the database, never in this repo.
