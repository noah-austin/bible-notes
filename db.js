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
  `);
}

// Refs from the passage field are the note's "main" passage; refs in the title or body are mentions.
function refsFor(n) {
  const main = Refs.extract(n.passage);
  const keys = new Set(main.map((r) => [r.book, r.ch, r.vs, r.ve].join(".")));
  const rest = Refs.extract(n.title + "\n" + n.body).filter((r) => !keys.has([r.book, r.ch, r.vs, r.ve].join(".")));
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

const NOTE_COLS = `n.id, n.title, n.passage, n.body, n.source, n.tags, n.created_at, n.updated_at,
  coalesce((SELECT json_agg(json_build_object('book', r.book, 'ch', r.chapter, 'vs', r.vs, 've', r.ve, 'main', r.main)
            ORDER BY r.main DESC, r.book, r.chapter, r.vs NULLS FIRST)
            FROM note_refs r WHERE r.note_id = n.id), '[]') AS refs`;

async function create(input) {
  const n = clean(input);
  return tx(async (c) => {
    const { rows } = await c.query(
      "INSERT INTO notes (title, passage, body, source, tags) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [n.title, n.passage, n.body, n.source, n.tags]);
    await saveRefs(c, rows[0].id, n);
    return rows[0].id;
  }).then(get);
}

async function update(id, input) {
  const old = await get(id);
  if (!old) return null;
  const n = clean(input, old);
  await tx(async (c) => {
    await c.query("UPDATE notes SET title=$2, passage=$3, body=$4, source=$5, tags=$6, updated_at=now() WHERE id=$1",
      [id, n.title, n.passage, n.body, n.source, n.tags]);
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

// A word query: full-text search, falling back to a plain substring match.
async function byText(q, opts = {}) {
  const params = [q];
  const where = filters(opts, params);
  const { rows } = await pool.query(
    `SELECT ${NOTE_COLS}, ts_rank(n.search, websearch_to_tsquery('english', $1)) AS score
     FROM notes n
     WHERE (n.search @@ websearch_to_tsquery('english', $1)
            OR n.title ILIKE '%' || $1 || '%' OR n.body ILIKE '%' || $1 || '%' OR $1 = ANY(n.tags))
     ${where.length ? "AND " + where.join(" AND ") : ""}
     ORDER BY score DESC, n.updated_at DESC LIMIT 200`, params);
  return rows;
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

module.exports = { pool, migrate, SOURCES, create, update, remove, get, list, search, chapter, counts, verseCounts, tags, all, reindex };
