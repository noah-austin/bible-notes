// Postgres connection, schema and queries.
const { Pool } = require("pg");
const Refs = require("./public/refs.js");

const url = process.env.DATABASE_URL;
const pool = new Pool({
  connectionString: url,
  ssl: url && /sslmode=require/.test(url) ? { rejectUnauthorized: false } : undefined,
});

const SOURCES = ["Personal study", "Saturday Precept", "Life group", "Sermon", "Ready Men", "Other"];

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notes (
      id         serial PRIMARY KEY,
      title      text NOT NULL DEFAULT '',
      passage    text NOT NULL DEFAULT '',
      body       text NOT NULL DEFAULT '',
      source     text NOT NULL DEFAULT 'Personal study',
      tags       text[] NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      search     tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(passage, '')), 'A') ||
        to_tsvector('english', coalesce(body, ''))
      ) STORED
    );
    CREATE INDEX IF NOT EXISTS notes_search_idx ON notes USING gin (search);
    CREATE INDEX IF NOT EXISTS notes_tags_idx ON notes USING gin (tags);
    -- A study groups notes that belong together (one Precept lesson, one sermon), in order.
    ALTER TABLE notes ADD COLUMN IF NOT EXISTS study text NOT NULL DEFAULT '';
    ALTER TABLE notes ADD COLUMN IF NOT EXISTS part integer NOT NULL DEFAULT 0;
    CREATE INDEX IF NOT EXISTS notes_study_idx ON notes (study, part);
    CREATE TABLE IF NOT EXISTS study_info (name text PRIMARY KEY, subtitle text NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS note_refs (
      note_id integer NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      book    smallint NOT NULL,
      chapter smallint NOT NULL,
      vs      smallint,
      ve      smallint,
      main    boolean NOT NULL DEFAULT false
    );
    CREATE INDEX IF NOT EXISTS note_refs_bc_idx ON note_refs (book, chapter);
    CREATE INDEX IF NOT EXISTS note_refs_note_idx ON note_refs (note_id);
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
  `);
}

// Refs from the passage field are the note's "main" passage; refs in the title or body are mentions.
function refsFor(n) {
  const main = Refs.extract(n.passage);
  const keys = new Set(main.map((r) => [r.book, r.ch, r.vs, r.ve].join(".")));
  const rest = Refs.extractIn(n.title + "\n" + n.body, main[0] && main[0].book).filter((r) => !keys.has([r.book, r.ch, r.vs, r.ve].join(".")));
  return main.map((r) => ({ ...r, main: true })).concat(rest.map((r) => ({ ...r, main: false })));
}

function clean(input, old = {}) {
  const pick = (k, d) => (input[k] !== undefined ? input[k] : old[k] !== undefined ? old[k] : d);
  const tags = pick("tags", []);
  return {
    title: String(pick("title", "")).trim().slice(0, 300),
    passage: String(pick("passage", "")).trim().slice(0, 300),
    body: String(pick("body", "")).slice(0, 200000),
    source: SOURCES.includes(pick("source", "")) ? pick("source") : old.source || "Personal study",
    tags: (Array.isArray(tags) ? tags : String(tags).split(","))
      .map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 30),
    study: String(pick("study", "")).replace(/\s+/g, " ").trim().slice(0, 200),
    part: input.part !== undefined && input.part !== null && input.part !== "" ? Math.max(0, Math.min(10000, parseInt(input.part, 10) || 0)) : null,
  };
}

async function saveRefs(client, id, n) {
  await client.query("DELETE FROM note_refs WHERE note_id = $1", [id]);
  for (const r of refsFor(n)) {
    await client.query("INSERT INTO note_refs (note_id, book, chapter, vs, ve, main) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, r.book, r.ch, r.vs, r.ve, r.main]);
  }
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

const NOTE_COLS = `n.id, n.title, n.passage, n.body, n.source, n.tags, n.study, n.part, n.created_at, n.updated_at,
  coalesce((SELECT json_agg(json_build_object('book', r.book, 'ch', r.chapter, 'vs', r.vs, 've', r.ve, 'main', r.main)
            ORDER BY r.main DESC, r.book, r.chapter, r.vs NULLS FIRST)
            FROM note_refs r WHERE r.note_id = n.id), '[]') AS refs`;

// A note added to a study without a part number goes at the end of it.
async function nextPart(c, study) {
  if (!study) return 0;
  const { rows } = await c.query("SELECT coalesce(max(part), 0) + 1 AS p FROM notes WHERE study = $1", [study]);
  return rows[0].p;
}

async function create(input) {
  const n = clean(input);
  return tx(async (c) => {
    const part = n.part != null ? n.part : await nextPart(c, n.study);
    const { rows } = await c.query(
      "INSERT INTO notes (title, passage, body, source, tags, study, part) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
      [n.title, n.passage, n.body, n.source, n.tags, n.study, part]);
    await saveRefs(c, rows[0].id, n);
    return rows[0].id;
  }).then(get);
}

async function update(id, input) {
  const old = await get(id);
  if (!old) return null;
  const n = clean(input, old);
  await tx(async (c) => {
    const part = n.part != null ? n.part : n.study === old.study ? old.part : await nextPart(c, n.study);
    await c.query("UPDATE notes SET title=$2, passage=$3, body=$4, source=$5, tags=$6, study=$7, part=$8, updated_at=now() WHERE id=$1",
      [id, n.title, n.passage, n.body, n.source, n.tags, n.study, part]);
    await saveRefs(c, id, n);
  });
  return get(id);
}

async function remove(id) {
  const { rowCount } = await pool.query("DELETE FROM notes WHERE id = $1", [id]);
  return rowCount > 0;
}

async function get(id) {
  const { rows } = await pool.query(`SELECT ${NOTE_COLS} FROM notes n WHERE n.id = $1`, [id]);
  return rows[0] || null;
}

// Filters shared by list and search: source and tag.
function filters(opts, params) {
  const where = [];
  if (opts.source) { params.push(opts.source); where.push(`n.source = $${params.length}`); }
  if (opts.tag) { params.push(String(opts.tag).toLowerCase()); where.push(`$${params.length} = ANY(n.tags)`); }
  if (opts.study) { params.push(opts.study); where.push(`n.study = $${params.length}`); }
  return where;
}

async function list(opts = {}) {
  const params = [];
  const where = filters(opts, params);
  params.push(Math.min(+opts.limit || 50, 500));
  const { rows } = await pool.query(
    `SELECT ${NOTE_COLS} FROM notes n ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY n.updated_at DESC LIMIT $${params.length}`, params);
  return rows;
}

// A reference query: notes whose refs overlap it. Main-passage notes and exact verses rank first.
async function byRef(ref, opts = {}) {
  const params = [ref.book];
  let cond = "r.book = $1";
  if (ref.ch) {
    params.push(ref.ch, ref.ch2 || ref.ch);
    cond += " AND r.chapter BETWEEN $2 AND $3";
    if (ref.vs != null && !ref.ch2) {
      params.push(ref.vs, ref.ve || ref.vs);
      cond += " AND (r.vs IS NULL OR (r.vs <= $5 AND coalesce(r.ve, r.vs) >= $4))";
    }
  }
  const where = filters(opts, params);
  const { rows } = await pool.query(
    `SELECT ${NOTE_COLS},
       (SELECT max((CASE WHEN r.main THEN 2 ELSE 0 END) + (CASE WHEN r.vs IS NOT NULL THEN 1 ELSE 0 END))
          FROM note_refs r WHERE r.note_id = n.id AND ${cond}) AS score
     FROM notes n
     WHERE EXISTS (SELECT 1 FROM note_refs r WHERE r.note_id = n.id AND ${cond})
     ${where.length ? "AND " + where.join(" AND ") : ""}
     ORDER BY score DESC, n.updated_at DESC LIMIT 200`, params);
  return rows;
}

// A word query: notes with all the words rank first, then notes with any of them, tags and substrings count too.
async function byText(q, opts = {}) {
  const words = q.toLowerCase().match(/[a-z0-9']{3,}/g) || [];
  const anyQ = words.map((w) => w.replace(/'/g, "")).filter(Boolean).join(" OR ") || q;
  const params = [q, anyQ, words.length ? words : [q.toLowerCase()]];
  const where = filters(opts, params);
  const { rows } = await pool.query(
    `SELECT ${NOTE_COLS},
       (CASE WHEN n.search @@ websearch_to_tsquery('english', $1) THEN 1 ELSE 0 END)
       + ts_rank(n.search, websearch_to_tsquery('english', $2))
       + (SELECT count(*) FROM unnest(n.tags) t, unnest($3::text[]) w WHERE t ILIKE '%' || w || '%') * 0.5 AS score
     FROM notes n
     WHERE (n.search @@ websearch_to_tsquery('english', $2)
            OR n.title ILIKE '%' || $1 || '%' OR n.body ILIKE '%' || $1 || '%'
            OR EXISTS (SELECT 1 FROM unnest(n.tags) t, unnest($3::text[]) w WHERE t ILIKE '%' || w || '%'))
     ${where.length ? "AND " + where.join(" AND ") : ""}
     ORDER BY score DESC, n.updated_at DESC LIMIT 200`, params);
  return rows;
}

// The notes library at a glance: per book, notes filed there (main passage) and notes that only mention it;
// per source; total.
async function overview() {
  const [{ rows: books }, { rows: sources }, { rows: [t] }] = await Promise.all([
    pool.query(`SELECT book, count(DISTINCT note_id) FILTER (WHERE main)::int AS filed,
                       count(DISTINCT note_id) FILTER (WHERE NOT main)::int AS mentioned
                FROM note_refs GROUP BY book ORDER BY book`),
    pool.query("SELECT source, count(*)::int AS n, max(updated_at) AS last FROM notes GROUP BY source ORDER BY n DESC"),
    pool.query("SELECT count(*)::int AS total, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM note_refs r WHERE r.note_id = notes.id))::int AS unfiled FROM notes"),
  ]);
  return { total: t.total, unfiled: t.unfiled, books, sources };
}

// All notes filed in a book, in Bible order (by the first verse of their main passage).
async function bookNotes(book) {
  const { rows } = await pool.query(
    `SELECT ${NOTE_COLS}, f.chapter AS at_ch, f.vs AS at_vs, f.ve AS at_ve, f.main AS at_main
     FROM notes n
     JOIN LATERAL (SELECT r.chapter, r.vs, r.ve, r.main FROM note_refs r WHERE r.note_id = n.id AND r.book = $1
                   ORDER BY r.main DESC, r.chapter, r.vs NULLS FIRST LIMIT 1) f ON true
     ORDER BY f.main DESC, f.chapter, f.vs NULLS FIRST, n.updated_at DESC`, [book]);
  return rows;
}

// Every study with its parts' main passages, source and dates (the client builds the labels).
async function studies() {
  const { rows } = await pool.query(
    `SELECT n.study, count(*)::int AS n, max(n.updated_at) AS last, min(n.created_at) AS first,
            mode() WITHIN GROUP (ORDER BY n.source) AS source,
            (SELECT subtitle FROM study_info i WHERE i.name = n.study) AS subtitle,
            coalesce((SELECT json_agg(DISTINCT jsonb_build_object('book', r.book, 'ch', r.chapter))
                      FROM note_refs r JOIN notes m ON m.id = r.note_id WHERE m.study = n.study AND r.main), '[]') AS refs,
            (SELECT min(r.book * 1000000 + r.chapter * 1000 + coalesce(r.vs, 0))
               FROM note_refs r JOIN notes m ON m.id = r.note_id WHERE m.study = n.study AND r.main) AS first_ref
     FROM notes n WHERE n.study <> '' GROUP BY n.study
     ORDER BY date_trunc('day', max(n.created_at)) DESC, first_ref NULLS LAST, n.study`);
  const { rows: [u] } = await pool.query("SELECT count(*)::int AS n FROM notes WHERE study = ''");
  return { studies: rows, loose: u.n };
}
async function studyInfo(name) {
  const { rows } = await pool.query("SELECT subtitle FROM study_info WHERE name = $1", [name]);
  return { subtitle: rows[0] ? rows[0].subtitle : "" };
}
async function setSubtitle(name, subtitle) {
  await pool.query(`INSERT INTO study_info (name, subtitle) VALUES ($1, $2)
    ON CONFLICT (name) DO UPDATE SET subtitle = EXCLUDED.subtitle`, [name, String(subtitle || "").trim().slice(0, 500)]);
}
async function studyNotes(name) {
  const { rows } = await pool.query(`SELECT ${NOTE_COLS} FROM notes n WHERE n.study = $1 ORDER BY n.part, n.id`, [name]);
  return rows;
}
// Reorder a study: ids in the order wanted.
async function orderStudy(name, ids) {
  await tx(async (c) => {
    for (let i = 0; i < ids.length; i++) await c.query("UPDATE notes SET part = $3 WHERE id = $1 AND study = $2", [ids[i], name, i + 1]);
  });
}

// Rename a study, or merge it into another by giving that one's name (its parts go after the others).
async function renameStudy(from, to) {
  to = String(to || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!to || to === from) return to;
  await tx(async (c) => {
    const { rows: [m] } = await c.query("SELECT coalesce(max(part), 0) AS p FROM notes WHERE study = $1", [to]);
    await c.query("UPDATE notes SET study = $2, part = part + $3 WHERE study = $1", [from, to, m.p]);
    await c.query(`INSERT INTO study_info (name, subtitle) SELECT $2, subtitle FROM study_info WHERE name = $1
      ON CONFLICT (name) DO NOTHING`, [from, to]);
    await c.query("DELETE FROM study_info WHERE name = $1", [from]);
  });
  return to;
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

// Every filed reference of the given notes (for key verses and connections).
async function refsOf(ids) {
  if (!ids.length) return [];
  const { rows } = await pool.query("SELECT note_id, book, chapter AS ch, vs, ve, main FROM note_refs WHERE note_id = ANY($1)", [ids]);
  return rows;
}

// Which notes are filed on which verses of a chapter.
async function chapterRefs(book, ch) {
  const { rows } = await pool.query(
    "SELECT note_id, vs, ve, main FROM note_refs WHERE book = $1 AND chapter = $2", [book, ch]);
  return rows;
}

// Notes connected to one note: on the same verses, or sharing a tag.
const STRUCTURAL = /^(overview|word-study|homework|greek|hebrew|discussion|sermon-on-the-mount|i-am|advent|precept-.*|lesson-.*)$/;

async function connected(id) {
  const n = await get(id);
  if (!n) return null;
  const { rows: sameVerses } = await pool.query(
    `SELECT DISTINCT ON (n.id) ${NOTE_COLS}, r2.book, r2.chapter AS ch, r2.vs, r2.ve
     FROM note_refs r1
     JOIN note_refs r2 ON r2.book = r1.book AND r2.chapter = r1.chapter AND r2.note_id <> r1.note_id
       AND (r1.vs IS NULL OR r2.vs IS NULL OR (r2.vs <= coalesce(r1.ve, r1.vs) AND coalesce(r2.ve, r2.vs) >= r1.vs))
     JOIN notes n ON n.id = r2.note_id
     WHERE r1.note_id = $1 AND (r1.main OR r1.vs IS NOT NULL)
     ORDER BY n.id, r2.main DESC LIMIT 30`, [id]);
  // Topic matches skip filing tags (overview, lesson-5, precept-matthew...) and notes in the same study,
  // which the study itself already links.
  const topics = n.tags.filter((t) => !STRUCTURAL.test(t));
  const { rows: sameTags } = topics.length ? await pool.query(
    `SELECT ${NOTE_COLS}, (SELECT array_agg(t) FROM unnest(n.tags) t WHERE t = ANY($2)) AS shared
     FROM notes n WHERE n.id <> $1 AND n.tags && $2 AND ($3 = '' OR n.study <> $3)
     ORDER BY (SELECT count(*) FROM unnest(n.tags) t WHERE t = ANY($2)) DESC, n.updated_at DESC LIMIT 20`, [id, topics, n.study || ""]) : { rows: [] };
  return { note: n, sameVerses, sameTags };
}

async function search(q, opts = {}) {
  const ref = Refs.parse(q);
  if (ref) return { kind: "ref", ref, label: Refs.format(ref), notes: await byRef(ref, opts) };
  return { kind: "text", notes: await byText(String(q).trim(), opts) };
}

// Notes for one chapter, each with the verse it is filed under.
async function chapter(book, ch) {
  const { rows } = await pool.query(
    `SELECT ${NOTE_COLS}, min(r.vs) AS first_verse, bool_or(r.main) AS is_main
     FROM notes n JOIN note_refs r ON r.note_id = n.id
     WHERE r.book = $1 AND r.chapter = $2
     GROUP BY n.id
     ORDER BY min(r.vs) NULLS FIRST, bool_or(r.main) DESC, n.updated_at DESC`, [book, ch]);
  return rows;
}

// How many notes each chapter of a book has (for the book view), and totals per book.
async function counts(book) {
  if (book) {
    const { rows } = await pool.query(
      "SELECT chapter, count(DISTINCT note_id)::int AS n FROM note_refs WHERE book = $1 GROUP BY chapter", [book]);
    return Object.fromEntries(rows.map((r) => [r.chapter, r.n]));
  }
  const { rows } = await pool.query("SELECT book, count(DISTINCT note_id)::int AS n FROM note_refs GROUP BY book");
  return Object.fromEntries(rows.map((r) => [r.book, r.n]));
}

// Notes per verse in a chapter: { verse: count }, with "0" meaning notes on the whole chapter.
async function verseCounts(book, ch) {
  const { rows } = await pool.query(
    `SELECT coalesce(vs, 0) AS vs, coalesce(ve, vs, 0) AS ve, note_id FROM note_refs WHERE book = $1 AND chapter = $2`, [book, ch]);
  const out = {};
  const seen = new Set();
  for (const r of rows) {
    for (let v = r.vs; v <= Math.min(r.ve, r.vs + 200); v++) {
      const k = v + ":" + r.note_id;
      if (seen.has(k)) continue;
      seen.add(k);
      out[v] = (out[v] || 0) + 1;
    }
  }
  return out;
}

async function tags() {
  const { rows } = await pool.query(
    "SELECT t AS tag, count(*)::int AS n FROM notes, unnest(tags) t GROUP BY t ORDER BY n DESC, t");
  return rows;
}

async function all() {
  const { rows } = await pool.query(`SELECT ${NOTE_COLS} FROM notes n ORDER BY n.id`);
  return rows;
}

// Recompute every note's refs (after the parser improves).
async function reindex() {
  const notes = await all();
  for (const n of notes) await tx((c) => saveRefs(c, n.id, n));
  return notes.length;
}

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

module.exports = { pool, tx, studyInfo, setSubtitle, renameStudy, STRUCTURAL, studies, studyNotes, orderStudy, overview, bookNotes, getCompare, saveCompare, refsOf, chapterRefs, connected, commentaries, upsertCommentary, addCommentaryEntries, commentaryFor, commentaryCounts, searchCommentary, deleteCommentary, pool, migrate, SOURCES, create, update, remove, get, list, search, chapter, counts, verseCounts, tags, all, reindex };
