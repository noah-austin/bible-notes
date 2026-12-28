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
// Each commentary is a book (e.g. Matthew Henry); entries are filed by book, chapter and verse range.
// vs NULL = an introduction or note on the whole chapter. chapter_end lets an entry span chapters.
async function commentaries() {
  const { rows } = await pool.query(
    `SELECT c.slug, c.title, c.author, c.short, c.tradition, c.year, c.license, c.sort,
            count(e.id)::int AS entries, count(DISTINCT e.book)::int AS books
     FROM commentaries c LEFT JOIN commentary_entries e ON e.commentary_id = c.id
     GROUP BY c.id ORDER BY c.sort, c.title`);
  return rows;
}

async function upsertCommentary(m) {
  const { rows } = await pool.query(
    `INSERT INTO commentaries (slug, title, author, short, tradition, year, license, sort)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (slug) DO UPDATE SET title=$2, author=$3, short=$4, tradition=$5, year=$6, license=$7, sort=$8
     RETURNING id, slug`,
    [m.slug, m.title, m.author || "", m.short || "", m.tradition || "", m.year || "", m.license || "", +m.sort || 100]);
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
    `SELECT c.slug, c.title, c.author, c.short, c.tradition, c.sort, e.id, e.chapter, e.vs, e.ve, e.chapter_end, e.heading, e.body
     FROM commentary_entries e JOIN commentaries c ON c.id = e.commentary_id
     WHERE ${cond}
     ORDER BY c.sort, c.title, e.chapter, e.vs NULLS FIRST, e.id`, params);
  const out = [];
  for (const r of rows) {
    let g = out[out.length - 1];
    if (!g || g.slug !== r.slug) out.push((g = { slug: r.slug, title: r.title, author: r.author, short: r.short, tradition: r.tradition, entries: [] }));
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


module.exports = { pool, tx, migrate, bibleRows, saveBibleBook, STRUCTURAL, getCompare, saveCompare, commentaries, upsertCommentary, addCommentaryEntries, commentaryFor, commentaryCounts, searchCommentary, deleteCommentary };
