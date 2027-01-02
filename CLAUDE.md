# Notes for Claude

- This is Darash, Noah's personal Bible study app (Hebrew darash, "to study," Ezra 7:10). The code is public; the notes live only in the Railway Postgres
  database. Never put note content, the password or the API token in the repo.
- Reference parsing lives in `public/refs.js` and is shared by the server and browser. If you change it, run
  `node test/refs.test.js`, then call `POST /api/reindex` on the live app so stored references are recomputed.
- Studies are documents (Dec 2026 second redesign, `docs.js`, `public/doc.js`, `public/editor.js`). Each study
  or single note is ONE row in `docs` (title, subtitle, passage, source, tags, body); the body is the whole
  printed sheet in light Markdown: `## ` per sheet section (h2, gold rule), `### ` sub-headings, `> ` gold verse
  boxes, `- ` bullets, a paragraph starting `**Application:**` for the teal box. `doc_refs` files each section
  under the verses its heading names ("Verses 2-4: Giving" uses the doc's passage for book and chapter;
  "8:1-4: The leper", "John 11:25") and the verses quoted in its verse boxes (main); other references in it are
  mentions. Recomputed on every save (`Doc.file`). When making a new sheet for the owner, also import it as one doc:
  POST /api/docs (or /api/docs/bulk {docs: [...]}) with kind "study". Transcribed handwritten notes: one doc of
  kind "note" per passage, keeping his wording.
- Categories (`docs.source`, `CATEGORIES` in docs.js, shown as a label on every listing): Precept Lesson Answers
  (answers to a Precept workbook lesson; title "Lesson 5: Matthew 8-10"), Section Study (the owner's own study of a
  passage; title the passage, "Matthew 8-10"), Topical Study, Sermon Notes, Life Group, Ready Men, Verse Notes (quick
  jots on a verse, labelled "Note"), Other. Kind "note" = a quick jot on a verse; kind "study" = a full printable document.
- Studies and notes live only in `docs` / `doc_refs`. The first version's `notes`, `note_refs` and `study_info`
  tables were converted into docs and then dropped (db.js migrate).
- Commentary pane (`#cpane`, `DK.com`, `drawCom`): commentary on the chapter being read; follows chapter changes and
  verse taps scroll it. With a study also open: three columns at >= 1100px (`body.three`), else tabs (`DK.front`). Layout in `deskClass`.
  "Hide the Bible" (`DK.nobible`, localStorage bn-nobible, book button in each pane head, key H; >= 760px and only while a chapter
  is open, `body.nobible`): for reading from a printed Bible, the study and/or commentary fill the screen (side by side when both,
  divider share `F3.n`); the top bar gets chapter arrows, and verse links in the panes open the verse panel instead of moving the Bible.
  A second study can sit in the commentary pane, read only (`DK.side`, `openSide`, `drawSide`, localStorage bn-side): from the
  study's More menu, from the chapter's study list while a study is open, or automatically when a new study is started while
  one is open. Its swap button makes it the one being written.
- The study desk: an open study sits beside the Bible (right pane, resizable, on iPad/computer widths >= 760px, so iPad portrait too;
  full screen with a Bible button on phones). Verse and word panels rise from the bottom of the Bible side while a
  study is open and offer "Quote the verse", "Insert reference" and "Add to study". Keyboard shortcuts are listed
  in `KEYS` in public/app.js (Cmd K, Cmd E, Cmd S, Cmd \\, N, /, arrows). The iPad with Magic Keyboard is a primary device.
- No emojis or decorative symbols anywhere; icons are inline SVG line drawings (`ICONS` in public/app.js).
- Visual style (Dec 2026 redesign, modeled on the feel of Olive Tree and VerseMate): reading first. Paper
  background, Literata serif for Scripture and notes, Inter for the interface, gold for notes, teal for links and
  the Field Guide. A slim top bar (passage picker, Aa settings), a bottom tab bar (Read, Notebook, Home, Field Guide) that becomes a left side rail on wide screens, and
  one panel (`openPanel`) that slides up on phones and docks right on wide screens. Avoid boxed, blocky layouts:
  use lists with hairline rules (`.list .item`) rather than cards. Themes: paper, sepia, night, auto.
- Translation is NASB 1995, used by permission of The Lockman Foundation (granted Dec 2026, no special conditions; the
  standard copyright notice is shown under each chapter). The text lives ONLY in the database (table `bible_text`,
  translation "NASB1995": reading items, the NASB footnotes by verse, and word links), loaded into memory at start by
  `english.load`. Never commit NASB text to this public repo. It was loaded from Bible Gateway, one chapter per page, with
  PUT /api/bible/nasb/:book {chapters: {c: {items, notes, words}}}; items add ["s", text] for psalm titles. Word links for
  the NASB are the BSB links carried over by matching words between the two translations (about 80% of content words).
  Chapters missing from the table fall back to the BSB in english/.
  Verse and psalm-title text carry invisible marks (Unicode private use, see english.js): U+E000/E001 supplied words
  (italics), U+E002/E003 words of Jesus (red letters), U+E004 a footnote place (n-th mark = notes[v][n]). /api/read keeps
  them for the reader (`markup` in app.js); `english.verses` and anything quoted drop them. Reading settings toggle each.
- Reading position: each chapter remembers its top verse (localStorage bn-pos). A jump that is not the next or previous
  chapter keeps the place you left in bn-back, shown as "Back to ..." (key B); using it swaps the two places.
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
- Bare references in a study body ("8:3") are filed under the book of the note's main passage (`Refs.extractIn`).
- Saving: every change is kept as a local draft (`bn-draft-<id>`) until the server has it; drafts are restored on
  open and pushed on start and when back online. A 409 offers "Keep mine" (save without `base`) or "Load theirs".
- Stored Markdown uses backslash escapes for literal characters (`\*`, and `\#`, `\-`, `\>` at a line start);
  editor.js writes them, `inline`/`inlineMd`/`Doc.plain` read them. Lists: `- ` bullets and `1. ` numbers, nested by
  two spaces a level (`DocEditor.listLine`/`listHtml`, shared with the read view); Tab / Shift+Tab nest items in the editor.
- Offline (public/sw.js): network first, saved copy when offline or slow. Shell files are listed in `FILES` (add new
  front-end files there and bump `SHELL`). The app keeps the library (`keepLibrary`), can download every chapter
  (`keepBible`, Reading settings), and queues quick notes written offline (`bn-pending`). Sign out clears the cache.
- Highlights (table `highlights`, db.js; POST /api/highlights {book, ch, s, e, color|null}; /api/read returns them): a place is
  verse * 100000 + character offset in the verse's text, not counting verse numbers or anything inside `sup` (`hlNodes`).
  Select text to get the color bar (`.hlbar`), or use the verse panel's colors for a whole verse (e = verse * 100000 + 99999).
  Painting (`paintHl`) wraps text pieces in `mark.hl`; included in /api/export.json.
- Verse marks: gold = study (opens beside), plum = quick note (opens in the text under its verse: `toggleQn`, edit/save/delete
  there), teal = Field Guide. On scroll only the side rail (phone: tab bar) hides; the top bar stays, with the chapter tabs (`.ch-tabs`) stuck under it. With the commentary open, a verse number still opens the verse panel (and scrolls the commentary).
- Don't use route() to refresh: it rebuilds the page. Pane and note actions update in place: refreshChapter() for new marks, history.replaceState to change the address, openDesk/openSide directly on wide screens. Wrap anything that changes the Bible column's width in keepPlace(fn) so the verse being read stays put.
