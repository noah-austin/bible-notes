// Postgres connection, the commentary library and cached comparisons. Studies and notes live in docs.js.
const { Pool } = require("pg");

const url = process.env.DATABASE_URL;
const pool = new Pool({
  connectionString: url,
  ssl: url && /sslmode=require/.test(url) ? { rejectUnauthorized: false } : undefined,
});

async function migrate() {
  await pool.query(`
    -- The first version's notes model, replaced by docs (see docs.js).
    DROP TABLE IF EXISTS note_refs;
    DROP TABLE IF EXISTS study_info;
    DROP TABLE IF EXISTS notes;
    CREATE TABLE IF NOT EXISTS commentaries (
      id        serial PRIMARY KEY,
      slug      text UNIQUE NOT NULL,
      title     text NOT NULL,
      author    text NOT NULL DEFAULT '',
      short     text NOT NULL DEFAULT '',
      tradition text NOT NULL DEFAULT '',
      year      text NOT NULL DEFAULT '',
      license   text NOT NULL DEFAULT '',
      private   boolean NOT NULL DEFAULT true,
      sort      integer NOT NULL DEFAULT 100,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE commentaries ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT '';
    ALTER TABLE commentaries ADD COLUMN IF NOT EXISTS about text NOT NULL DEFAULT '';
    CREATE TABLE IF NOT EXISTS commentary_entries (
      id            serial PRIMARY KEY,
      commentary_id integer NOT NULL REFERENCES commentaries(id) ON DELETE CASCADE,
      book          smallint NOT NULL,
      chapter       smallint NOT NULL,
      vs            smallint,
      ve            smallint,
      chapter_end   smallint,
      heading       text NOT NULL DEFAULT '',
      body          text NOT NULL,
      search        tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(heading, '') || ' ' || body)) STORED
    );
    CREATE INDEX IF NOT EXISTS commentary_entries_bc_idx ON commentary_entries (book, chapter);
    CREATE INDEX IF NOT EXISTS commentary_entries_c_idx ON commentary_entries (commentary_id, book, chapter);
    CREATE INDEX IF NOT EXISTS commentary_entries_search_idx ON commentary_entries USING gin (search);
    -- Highlights in the Bible text. A place is verse * 100000 + character offset in the verse's text (verse
    -- numbers and footnote letters not counted); s is inclusive, e exclusive. e = verse * 100000 + 99999 means
    -- to the end of that verse.
    CREATE TABLE IF NOT EXISTS highlights (
      id serial PRIMARY KEY, book smallint NOT NULL, chapter smallint NOT NULL,
      s integer NOT NULL, e integer NOT NULL, color text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS highlights_bc_idx ON highlights (book, chapter);
    CREATE TABLE IF NOT EXISTS commentary_compare (
      book smallint NOT NULL, chapter smallint NOT NULL, vs smallint NOT NULL,
      input_hash text NOT NULL, result jsonb NOT NULL, model text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (book, chapter, vs)
    );
    -- Licensed Bible text (NASB 1995, used by permission of The Lockman Foundation). It lives only here,
    -- never in the public repository. items: reading items as english.js gives them; notes: the
    -- translation's footnotes by verse; words: English-word links to the original, as align.js gives them.
    CREATE TABLE IF NOT EXISTS bible_text (
      translation text NOT NULL, book smallint NOT NULL, chapter smallint NOT NULL,
      items jsonb NOT NULL, notes jsonb NOT NULL DEFAULT '{}', words jsonb,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (translation, book, chapter)
    );
  `);
  for (const [slug, [kind, about]] of Object.entries(KINDS))
    await pool.query("UPDATE commentaries SET kind = $2, about = $3 WHERE slug = $1 AND (kind <> $2 OR about <> $3)", [slug, kind, about]);
}

async function bibleRows(tr) {
  const { rows } = await pool.query("SELECT book, chapter, items, notes, words FROM bible_text WHERE translation = $1", [tr]);
  return rows;
}
// Replace one book's chapters: { chapter: { items, notes, words } }.
async function saveBibleBook(tr, book, chapters) {
  return tx(async (c) => {
    await c.query("DELETE FROM bible_text WHERE translation = $1 AND book = $2", [tr, book]);
    let n = 0;
    for (const [ch, x] of Object.entries(chapters)) {
      await c.query("INSERT INTO bible_text (translation, book, chapter, items, notes, words) VALUES ($1,$2,$3,$4,$5,$6)",
        [tr, book, +ch, JSON.stringify(x.items), JSON.stringify(x.notes || {}), x.words ? JSON.stringify(x.words) : null]);
      n++;
    }
    return n;
  });
}


async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

async function getCompare(book, ch, vs) {
  const { rows } = await pool.query("SELECT * FROM commentary_compare WHERE book = $1 AND chapter = $2 AND vs = $3", [book, ch, vs]);
  return rows[0] || null;
}
async function saveCompare(book, ch, vs, hash, result, model) {
  await pool.query(
    `INSERT INTO commentary_compare (book, chapter, vs, input_hash, result, model) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (book, chapter, vs) DO UPDATE SET input_hash = $4, result = $5, model = $6, created_at = now()`,
    [book, ch, vs, hash, JSON.stringify(result), model]);
}


// Tags that describe the structure of a study rather than its topic (left out of the Topics list).
const STRUCTURAL = /^(overview|word-study|homework|greek|hebrew|discussion|sermon-on-the-mount|i-am|advent|precept-.*|lesson-.*)$/;

// ---- Commentary library ----
// What kind of work each commentary is, and what it shows, for the library and the Commentary tab:
// slug -> [kind, about]. Filled in on startup for commentaries already loaded.
const KINDS = {
  tsk: ["Cross-references", "Lists of other verses that share a word or idea with each verse. No commentary of its own."],
  tyndale: ["Study notes", "Short notes like the ones at the foot of a study Bible page: background, meaning and key terms."],
  constable: ["Verse-by-verse commentary", "In-depth explanation of each passage, with outlines, background, word notes and the main views on hard verses."],
  "matthew-henry": ["Devotional commentary", "Explains a few verses at a time and draws out lessons for life. Comments on sections, not single verses."],
  jfb: ["Verse-by-verse commentary", "Brief notes on each verse: what it means, with some word and background notes."],
  barnes: ["Verse-by-verse commentary", "Clear explanations of each verse and phrase for ordinary readers. New Testament only."],
  "keil-delitzsch": ["Technical commentary", "Detailed, scholarly notes on the Hebrew text. Old Testament only."],
  gill: ["Verse-by-verse commentary", "Long notes on each verse, drawing heavily on Jewish writings."],
  clarke: ["Verse-by-verse commentary", "Notes on each verse, strong on history and language."],
  calvin: ["Expository commentary", "Calvin's explanation of a passage, a few verses at a time. Not every book."],
  robertson: ["Greek word notes", "Takes the key Greek words of each verse and explains their meaning, tense and grammar in plain English. New Testament only."],
  vincent: ["Greek word notes", "Explains the meaning and background of key Greek words, verse by verse. New Testament only."],
  utley: ["Study guide commentary", "Modern evangelical notes, phrase by phrase: word meanings, how translations differ, special topics and discussion questions."],
};

// Each commentary is a book (e.g. Matthew Henry); entries are filed by book, chapter and verse range.
// vs NULL = an introduction or note on the whole chapter. chapter_end lets an entry span chapters.
async function commentaries() {
  const { rows } = await pool.query(
    `SELECT c.slug, c.title, c.author, c.short, c.tradition, c.year, c.license, c.sort, c.kind, c.about,
            count(e.id)::int AS entries, count(DISTINCT e.book)::int AS books
     FROM commentaries c LEFT JOIN commentary_entries e ON e.commentary_id = c.id
     GROUP BY c.id ORDER BY c.sort, c.title`);
  return rows;
}

async function upsertCommentary(m) {
  const { rows } = await pool.query(
    `INSERT INTO commentaries (slug, title, author, short, tradition, year, license, sort, kind, about)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (slug) DO UPDATE SET title=$2, author=$3, short=$4, tradition=$5, year=$6, license=$7, sort=$8, kind=$9, about=$10
     RETURNING id, slug`,
    [m.slug, m.title, m.author || "", m.short || "", m.tradition || "", m.year || "", m.license || "", +m.sort || 100,
     m.kind || (KINDS[m.slug] || [])[0] || "", m.about || (KINDS[m.slug] || [])[1] || ""]);
  return rows[0];
}

// Add entries; with replace=true, first clears that commentary's entries for the books being loaded.
async function addCommentaryEntries(slug, entries, replace) {
  const { rows } = await pool.query("SELECT id FROM commentaries WHERE slug = $1", [slug]);
  if (!rows[0]) return null;
  const cid = rows[0].id;
  const clean = entries.map((e) => ({
    book: +e.book, chapter: +e.chapter, vs: e.vs == null ? null : +e.vs, ve: e.ve == null ? null : +e.ve,
    chapter_end: e.chapter_end == null ? null : +e.chapter_end, heading: String(e.heading || "").slice(0, 500), body: String(e.body || ""),
  })).filter((e) => e.book >= 1 && e.book <= 66 && e.chapter >= 1 && e.body.trim());
  return tx(async (c) => {
    if (replace) {
      const books = [...new Set(clean.map((e) => e.book))];
      if (books.length) await c.query("DELETE FROM commentary_entries WHERE commentary_id = $1 AND book = ANY($2)", [cid, books]);
    }
    // Insert in batches with one statement each.
    for (let i = 0; i < clean.length; i += 500) {
      const batch = clean.slice(i, i + 500);
      const vals = [], params = [];
      batch.forEach((e, j) => {
        const o = j * 8;
        vals.push(`($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7},$${o + 8})`);
        params.push(cid, e.book, e.chapter, e.vs, e.ve, e.chapter_end, e.heading, e.body);
      });
      await c.query(`INSERT INTO commentary_entries (commentary_id, book, chapter, vs, ve, chapter_end, heading, body) VALUES ${vals.join(",")}`, params);
    }
    return clean.length;
  });
}

// Commentary on a chapter, or on one verse/range of it, grouped by commentary in library order.
async function commentaryFor(book, ch, vs, ve) {
  const params = [book, ch];
  let cond = "e.book = $1 AND $2 BETWEEN e.chapter AND coalesce(e.chapter_end, e.chapter)";
  if (vs != null) {
    params.push(vs, ve || vs);
    cond += " AND (e.vs IS NULL OR (e.vs <= $4 AND coalesce(e.ve, e.vs) >= $3))";
  }
  const { rows } = await pool.query(
    `SELECT c.slug, c.title, c.author, c.short, c.tradition, c.kind, c.sort, e.id, e.chapter, e.vs, e.ve, e.chapter_end, e.heading, e.body
     FROM commentary_entries e JOIN commentaries c ON c.id = e.commentary_id
     WHERE ${cond}
     ORDER BY c.sort, c.title, e.chapter, e.vs NULLS FIRST, e.id`, params);
  const out = [];
  for (const r of rows) {
    let g = out[out.length - 1];
    if (!g || g.slug !== r.slug) out.push((g = { slug: r.slug, title: r.title, author: r.author, short: r.short, tradition: r.tradition, kind: r.kind, entries: [] }));
    g.entries.push({ id: r.id, chapter: r.chapter, vs: r.vs, ve: r.ve, chapter_end: r.chapter_end, heading: r.heading, body: r.body });
  }
  return out;
}

// Which verses of a chapter have commentary: { verse: number of commentaries }.
async function commentaryCounts(book, ch) {
  const { rows } = await pool.query(
    `SELECT commentary_id, coalesce(vs, 0) AS vs, coalesce(ve, vs, 0) AS ve FROM commentary_entries
     WHERE book = $1 AND $2 BETWEEN chapter AND coalesce(chapter_end, chapter)`, [book, ch]);
  const out = {}, seen = new Set();
  for (const r of rows) for (let v = r.vs; v <= Math.min(r.ve, r.vs + 200); v++) {
    const k = v + ":" + r.commentary_id;
    if (!seen.has(k)) { seen.add(k); out[v] = (out[v] || 0) + 1; }
  }
  return out;
}

async function searchCommentary(q, limit = 30) {
  const { rows } = await pool.query(
    `SELECT c.slug, c.title, c.short, e.book, e.chapter, e.vs, e.ve,
            ts_headline('english', e.body, websearch_to_tsquery('english', $1), 'MaxWords=30, MinWords=12, StartSel=<<, StopSel=>>') AS snippet
     FROM commentary_entries e JOIN commentaries c ON c.id = e.commentary_id
     WHERE e.search @@ websearch_to_tsquery('english', $1)
     ORDER BY ts_rank(e.search, websearch_to_tsquery('english', $1)) DESC LIMIT $2`, [q, limit]);
  return rows;
}

async function deleteCommentary(slug) {
  const { rowCount } = await pool.query("DELETE FROM commentaries WHERE slug = $1", [slug]);
  return rowCount > 0;
}

const HL_COLORS = ["yellow", "green", "blue", "pink", "orange"];
async function highlights(book, ch) {
  const { rows } = await pool.query("SELECT s, e, color FROM highlights WHERE book = $1 AND chapter = $2 ORDER BY s", [book, ch]);
  return rows;
}
// Paint [s, e) with a color, or clear it (color null). What was there before keeps the parts outside the range.
async function setHighlight(book, ch, s, e, color) {
  if (!(e > s)) return highlights(book, ch);
  if (color && !HL_COLORS.includes(color)) throw new Error("Unknown color.");
  await tx(async (c) => {
    const { rows } = await c.query("DELETE FROM highlights WHERE book = $1 AND chapter = $2 AND s < $4 AND e > $3 RETURNING s, e, color", [book, ch, s, e]);
    const keep = [];
    for (const r of rows) { if (r.s < s) keep.push([r.s, s, r.color]); if (r.e > e) keep.push([e, r.e, r.color]); }
    if (color) keep.push([s, e, color]);
    for (const [a, b, col] of keep) await c.query("INSERT INTO highlights (book, chapter, s, e, color) VALUES ($1, $2, $3, $4, $5)", [book, ch, a, b, col]);
  });
  return highlights(book, ch);
}
async function allHighlights() {
  const { rows } = await pool.query("SELECT book, chapter, s, e, color, created_at FROM highlights ORDER BY book, chapter, s");
  return rows;
}

module.exports = { highlights, setHighlight, allHighlights, KINDS, pool, tx, migrate, bibleRows, saveBibleBook, STRUCTURAL, getCompare, saveCompare, commentaries, upsertCommentary, addCommentaryEntries, commentaryFor, commentaryCounts, searchCommentary, deleteCommentary };
