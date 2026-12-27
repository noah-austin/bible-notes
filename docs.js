// Documents: each study (or single note) is one continuous document. Sections ("## Heading")
// are filed under their verses in doc_refs. The old notes table is left as it was, so the
// previous version of the app still works if we switch back.
const Refs = require("./public/refs.js");
const Doc = require("./public/doc.js");
const { pool, tx } = require("./db");

// What kind of study a document is. Shown as a label everywhere it is listed, in this order.
const CATEGORIES = ["Precept Lesson Answers", "Section Study", "Topical Study", "Sermon Notes", "Life Group", "Ready Men", "Verse Notes", "Other"];
const SOURCES = CATEGORIES;

const KINDS = ["study", "note"];

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS docs (
      id         serial PRIMARY KEY,
      kind       text NOT NULL DEFAULT 'study',
      title      text NOT NULL DEFAULT '',
      subtitle   text NOT NULL DEFAULT '',
      passage    text NOT NULL DEFAULT '',
      source     text NOT NULL DEFAULT 'Personal study',
      tags       text[] NOT NULL DEFAULT '{}',
      body       text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      search     tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(title, '') || ' ' || coalesce(subtitle, '')), 'A') ||
        to_tsvector('english', coalesce(body, ''))) STORED
    );
    CREATE INDEX IF NOT EXISTS docs_search_idx ON docs USING gin (search);
    CREATE TABLE IF NOT EXISTS doc_refs (
      doc_id  integer NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
      sec     integer NOT NULL,
      anchor  text NOT NULL DEFAULT 'top',
      heading text NOT NULL DEFAULT '',
      book    smallint NOT NULL,
      chapter smallint NOT NULL,
      ch2     smallint,
      vs      smallint,
      ve      smallint,
      main    boolean NOT NULL DEFAULT false
    );
    CREATE INDEX IF NOT EXISTS doc_refs_idx ON doc_refs (book, chapter);
    CREATE INDEX IF NOT EXISTS doc_refs_doc_idx ON doc_refs (doc_id);
  `);
  // Categories of the first version: Saturday Precept split into lesson answers and section studies.
  await pool.query(`UPDATE docs SET source = CASE
      WHEN source = 'Saturday Precept' AND title ~* 'lesson [0-9]+' THEN 'Precept Lesson Answers'
      WHEN source = 'Saturday Precept' THEN 'Section Study'
      WHEN source = 'Sermon' THEN 'Sermon Notes' WHEN source = 'Life group' THEN 'Life Group'
      WHEN source IN ('Personal study', 'Personal') THEN 'Verse Notes' ELSE source END
    WHERE source IN ('Saturday Precept', 'Sermon', 'Life group', 'Personal study', 'Personal')`);
  await pool.query("ALTER TABLE docs ALTER COLUMN source SET DEFAULT 'Verse Notes'");
  const { rows: [d] } = await pool.query("SELECT count(*)::int AS n FROM docs");
  const { rows: [n] } = await pool.query("SELECT count(*)::int AS n FROM notes");
  if (!d.n && n.n) await fromNotes();
}

// One-time conversion: each study becomes one document (its sections under "## " headings,
// sub-headings demoted to "### "), each single note its own document.
async function fromNotes() {
  const { rows: notes } = await pool.query("SELECT * FROM notes ORDER BY study, part, id");
  const { rows: info } = await pool.query("SELECT name, subtitle FROM study_info").catch(() => ({ rows: [] }));
  const sub = Object.fromEntries(info.map((r) => [r.name, r.subtitle]));
  const { rows: refs } = await pool.query("SELECT note_id, book, chapter FROM note_refs WHERE main");
  const studies = new Map();
  for (const x of notes) if (x.study) (studies.get(x.study) || studies.set(x.study, []).get(x.study)).push(x);
  for (const [name, parts] of studies) {
    const ids = new Set(parts.map((p) => p.id));
    const body = parts.map((p) => `## ${p.title || p.passage || "Section"}\n\n${demote(p.body)}`).join("\n\n");
    const tags = [...new Set(parts.flatMap((p) => p.tags))].filter((t) => !/^(overview|homework|word-study)$/.test(t)).slice(0, 30);
    await create({ kind: "study", title: name, subtitle: sub[name] || "", source: parts[0].source, tags,
      passage: spanOf(refs.filter((r) => ids.has(r.note_id))), body, created_at: parts[0].created_at });
  }
  for (const x of notes.filter((x) => !x.study))
    await create({ kind: "note", title: x.title, passage: x.passage, source: x.source, tags: x.tags, body: x.body, created_at: x.created_at });
}
const demote = (b) => String(b || "").replace(/^#{1,3}\s+/gm, "### ");

// "Matthew 8-10", "John 11, 14; 1 Thessalonians 4"; empty for topical studies (3+ books).
function spanOf(refs) {
  const by = new Map();
  for (const r of refs) { if (!by.has(r.book)) by.set(r.book, new Set()); by.get(r.book).add(r.chapter); }
  if (!by.size || by.size > 2) return "";
  return [...by].sort((a, b) => a[0] - b[0]).map(([b, chs]) => {
    const c = [...chs].sort((x, y) => x - y), runs = [];
    for (const x of c) { const l = runs[runs.length - 1]; if (l && x === l[1] + 1) l[1] = x; else runs.push([x, x]); }
    return runs.map(([a, z]) => Refs.name(b) + " " + (a === z ? a : a + "-" + z)).join("; ");
  }).join("; ");
}

function clean(input, old = {}) {
  const pick = (k, d) => (input[k] !== undefined ? input[k] : old[k] !== undefined ? old[k] : d);
  const tags = pick("tags", []);
  return {
    kind: KINDS.includes(pick("kind", "")) ? pick("kind") : old.kind || "study",
    title: String(pick("title", "")).trim().slice(0, 300),
    subtitle: String(pick("subtitle", "")).trim().slice(0, 500),
    passage: String(pick("passage", "")).trim().slice(0, 300),
    source: SOURCES.includes(pick("source", "")) ? pick("source") : old.source || (pick("kind", "") === "note" ? "Verse Notes" : "Section Study"),
    tags: (Array.isArray(tags) ? tags : String(tags).split(",")).map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 30),
    body: String(pick("body", "")).slice(0, 400000),
  };
}

async function saveRefs(c, id, d) {
  await c.query("DELETE FROM doc_refs WHERE doc_id = $1", [id]);
  const refs = Doc.file(d);
  for (const r of refs)
    await c.query("INSERT INTO doc_refs (doc_id, sec, anchor, heading, book, chapter, ch2, vs, ve, main) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [id, r.sec, r.anchor, r.heading.slice(0, 300), r.book, r.ch, r.ch2, r.vs, r.ve, r.main]);
}

const LIST_COLS = `d.id, d.kind, d.title, d.subtitle, d.passage, d.source, d.tags, d.created_at, d.updated_at,
  left(d.body, 600) AS head, length(d.body) AS size,
  (SELECT count(*)::int FROM regexp_matches(d.body, '(^|\\n)## ', 'g')) AS sections`;

async function create(input) {
  const d = clean(input);
  const id = await tx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO docs (kind, title, subtitle, passage, source, tags, body, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7, coalesce($8, now()), now()) RETURNING id`,
      [d.kind, d.title, d.subtitle, d.passage, d.source, d.tags, d.body, input.created_at || null]);
    await saveRefs(c, rows[0].id, d);
    return rows[0].id;
  });
  return get(id);
}

async function update(id, input) {
  const old = await get(id);
  if (!old) return null;
  // Optimistic check: an editor on another device may have saved since this one loaded.
  if (input.base && new Date(input.base).getTime() < new Date(old.updated_at).getTime() - 500) {
    const e = new Error("This study was changed on another device. Reload to get the latest version.");
    e.status = 409; throw e;
  }
  const d = clean(input, old);
  await tx(async (c) => {
    await c.query("UPDATE docs SET kind=$2, title=$3, subtitle=$4, passage=$5, source=$6, tags=$7, body=$8, updated_at=now() WHERE id=$1",
      [id, d.kind, d.title, d.subtitle, d.passage, d.source, d.tags, d.body]);
    await saveRefs(c, id, d);
  });
  return get(id);
}

async function remove(id) {
  const { rowCount } = await pool.query("DELETE FROM docs WHERE id = $1", [id]);
  return rowCount > 0;
}

async function get(id) {
  const { rows } = await pool.query("SELECT id, kind, title, subtitle, passage, source, tags, body, created_at, updated_at FROM docs WHERE id = $1", [id]);
  return rows[0] || null;
}

async function list({ source, tag, kind, limit } = {}) {
  const where = [], params = [];
  if (source) { params.push(source); where.push(`d.source = $${params.length}`); }
  if (tag) { params.push(String(tag).toLowerCase()); where.push(`$${params.length} = ANY(d.tags)`); }
  if (kind) { params.push(kind); where.push(`d.kind = $${params.length}`); }
  params.push(Math.min(+limit || 500, 1000));
  const { rows } = await pool.query(`SELECT ${LIST_COLS} FROM docs d ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY d.updated_at DESC LIMIT $${params.length}`, params);
  return rows;
}

// Sections that touch a passage. ref: { book, ch, ch2?, vs?, ve? }.
async function byRef(ref) {
  const params = [ref.book];
  let cond = "r.book = $1";
  if (ref.ch) {
    params.push(ref.ch, ref.ch2 || ref.ch);
    cond += " AND r.chapter <= $3 AND coalesce(r.ch2, r.chapter) >= $2";
    if (ref.vs != null && !ref.ch2) {
      params.push(ref.vs, ref.ve || ref.vs);
      cond += ` AND (r.vs IS NULL OR (r.vs <= $5 AND coalesce(r.ve, r.vs) >= $4))`;
    }
  }
  const { rows } = await pool.query(
    `SELECT r.doc_id, r.sec, r.anchor, r.heading, r.book, r.chapter AS ch, r.ch2, r.vs, r.ve, r.main,
            d.title, d.subtitle, d.kind, d.source, d.passage, d.body, d.updated_at
     FROM doc_refs r JOIN docs d ON d.id = r.doc_id WHERE ${cond}
     ORDER BY r.main DESC, (r.vs IS NULL), r.vs, d.updated_at DESC LIMIT 400`, params);
  return sectionHits(rows);
}

// One hit per section (main wins), with that section's text for a preview.
function sectionHits(rows) {
  const out = new Map();
  for (const r of rows) {
    const k = r.doc_id + ":" + r.sec;
    const prev = out.get(k);
    if (prev && (prev.main || !r.main)) continue;
    const secs = Doc.sections(r.body);
    const s = r.sec >= 0 ? secs[r.sec] : null;
    out.set(k, { doc: r.doc_id, title: r.title, subtitle: r.subtitle, kind: r.kind, source: r.source, sec: r.sec, anchor: r.anchor,
      heading: r.heading, main: r.main, at: Refs.format({ book: r.book, ch: r.ch, ch2: r.ch2, vs: r.vs, ve: r.ve }), book: r.book, ch: r.ch, vs: r.vs, ve: r.ve,
      preview: Doc.plain(s ? s.text : secs[0].text || r.body).slice(0, 220) });
  }
  return [...out.values()];
}

// Text search across documents; reports which section the words are in.
async function byText(q) {
  const words = q.toLowerCase().match(/[a-z0-9']{3,}/g) || [];
  const { rows } = await pool.query(
    `SELECT d.id, d.kind, d.title, d.subtitle, d.source, d.passage, d.body, d.updated_at,
       ts_rank(d.search, websearch_to_tsquery('english', $1)) + (d.title ILIKE '%' || $1 || '%')::int AS score
     FROM docs d
     WHERE d.search @@ websearch_to_tsquery('english', $1) OR d.title ILIKE '%' || $1 || '%' OR d.body ILIKE '%' || $1 || '%'
        OR EXISTS (SELECT 1 FROM unnest(d.tags) t WHERE t = ANY($2))
     ORDER BY score DESC, d.updated_at DESC LIMIT 100`, [q, words]);
  const hits = [];
  for (const d of rows) {
    const secs = Doc.sections(d.body);
    const found = secs.filter((s) => words.some((w) => (s.heading + " " + s.text).toLowerCase().includes(w)));
    for (const s of (found.length ? found : [secs[0]]).slice(0, 4)) {
      const text = Doc.plain(s.text), low = text.toLowerCase();
      const at = Math.max(0, Math.min(...words.map((w) => { const i = low.indexOf(w); return i < 0 ? 1e9 : i; })) - 70);
      hits.push({ doc: d.id, title: d.title, subtitle: d.subtitle, kind: d.kind, source: d.source, sec: s.i, anchor: s.anchor,
        heading: s.heading, preview: (at > 0 ? "..." : "") + text.slice(at === 1e9 - 70 ? 0 : at, (at === 1e9 - 70 ? 0 : at) + 220) });
    }
  }
  return { hits, words };
}

// What the reader needs for a chapter: per verse, the sections filed there (main) and mentions.
async function chapter(book, ch) {
  const { rows } = await pool.query(
    `SELECT r.doc_id, r.sec, r.anchor, r.heading, r.chapter, r.ch2, r.vs, r.ve, r.main, d.title, d.kind, d.source
     FROM doc_refs r JOIN docs d ON d.id = r.doc_id
     WHERE r.book = $1 AND r.chapter <= $2 AND coalesce(r.ch2, r.chapter) >= $2`, [book, ch]);
  const docs = new Map();
  const starts = {}; // verse -> sections whose passage starts there
  for (const r of rows) {
    if (!docs.has(r.doc_id)) docs.set(r.doc_id, { id: r.doc_id, title: r.title, kind: r.kind, source: r.source, sections: 0, main: false });
    const d = docs.get(r.doc_id);
    if (r.main) { d.main = true; if (r.sec >= 0) d.sections++; }
    if (r.main && r.vs != null && r.chapter === ch && !r.ch2) {
      (starts[r.vs] = starts[r.vs] || []).push({ doc: r.doc_id, anchor: r.anchor, heading: r.heading, title: r.title, ve: r.ve });
    }
  }
  return { docs: [...docs.values()].sort((a, b) => b.main - a.main || b.sections - a.sections), starts };
}

async function tags() {
  const { rows } = await pool.query("SELECT t AS tag, count(*)::int AS n FROM docs, unnest(tags) t GROUP BY t ORDER BY n DESC, t");
  return rows;
}

async function counts() {
  const { rows } = await pool.query(`SELECT book, count(DISTINCT doc_id)::int AS n FROM doc_refs WHERE main GROUP BY book`);
  return Object.fromEntries(rows.map((r) => [r.book, r.n]));
}

async function chapterCounts(book) {
  const { rows } = await pool.query(`SELECT chapter, count(DISTINCT doc_id)::int AS n FROM doc_refs WHERE main AND book = $1 GROUP BY chapter`, [book]);
  return Object.fromEntries(rows.map((r) => [r.chapter, r.n]));
}

async function all() {
  const { rows } = await pool.query("SELECT * FROM docs ORDER BY kind, title, id");
  return rows.map(({ search, ...d }) => d);
}

async function reindex() {
  const { rows } = await pool.query("SELECT id, passage, body FROM docs");
  for (const d of rows) await tx((c) => saveRefs(c, d.id, d));
  return rows.length;
}

module.exports = { CATEGORIES, migrate, create, update, remove, get, list, byRef, byText, chapter, tags, counts, chapterCounts, all, reindex, spanOf, fromNotes };
