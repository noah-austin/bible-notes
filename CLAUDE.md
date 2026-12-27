# Notes for Claude

- This is Darash, Noah's personal Bible study app (Hebrew darash, "to study," Ezra 7:10). The code is public; the notes live only in the Railway Postgres
  database. Never put note content, the password or the API token in the repo.
- Reference parsing lives in `public/refs.js` and is shared by the server and browser. If you change it, run
  `node test/refs.test.js`, then call `POST /api/reindex` on the live app so stored references are recomputed.
- Adding notes for Noah (e.g. transcribed photos of his handwritten Bible notes): use `POST /api/notes/bulk`
  with one note per passage. Put the main verses in `passage`, keep his wording, and set `source` and `tags`.
- Studies mirror Noah's printed study sheets (the PDFs Claude makes for Saturday Precept, sermons, etc.).
  One sheet = one study: the study name is the sheet's title, `study_info.subtitle` its subtitle, and each
  section (h2) of the sheet is one note, in sheet order (`part`), titled exactly as the sheet heading
  ("Background", "Verses 2-4: Giving", "Word studies (Greek)", "Summary", "Discussion questions"). Keep the
  sheet's formatting in the body: `# ` for its sub-headings, `> ` for the gold verse boxes, and a paragraph
  starting `**Application:**` for the teal box. When making a new sheet for him, also import it this way
  (POST /api/notes/bulk with `study` and `part`, then PUT /api/studies/:name with `subtitle`). The study page
  shows the whole sheet and prints it in the same layout.
- No emojis or decorative symbols anywhere; icons are inline SVG line drawings (`ICONS` in public/app.js).
- Visual style (Dec 2026 redesign, modeled on the feel of Olive Tree and VerseMate): reading first. Paper
  background, Literata serif for Scripture and notes, Inter for the interface, gold for notes, teal for links and
  the Field Guide. A slim top bar (passage picker, Aa settings), a bottom tab bar (Read, Notes, Home, Guide) that becomes a left side rail on wide screens, and
  one panel (`openPanel`) that slides up on phones and docks right on wide screens. Avoid boxed, blocky layouts:
  use lists with hairline rules (`.list .item`) rather than cards. Themes: paper, sepia, night, auto.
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
- Tap-a-word: `align/{book}.json.gz` maps each English word of the BSB text to its Greek/Hebrew word
  (built from the public-domain BSB translation tables by `tools/build_align.py`; check with
  `node tools/verify_align.js`). Rebuild it whenever `english/` or `lang/` is rebuilt.
- Commentary comparison (`compare.js`): the verse panel's Compare tab shows each commentary side by side; with
  `ANTHROPIC_API_KEY` set on Railway it also asks Claude for where they agree and differ, cached per verse in
  `commentary_compare` (redone when the commentaries change). `COMPARE_MODEL` overrides the model.
- Bare references in a note body ("8:3") are filed under the book of the note's main passage (`Refs.extractIn`).
