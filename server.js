// Darash: a small personal notes app with verse-aware search.
const crypto = require("crypto");
const path = require("path");
const express = require("express");
const compression = require("compression");
const db = require("./db");
const docs = require("./docs");
const lang = require("./lang");
const fg = require("./fieldguide");
const importer = require("./commentary_import");
const english = require("./english");
const compare = require("./compare");
const align = require("./align");
const Refs = require("./public/refs.js");

const PORT = process.env.PORT || 3000;
const PASSWORD = process.env.APP_PASSWORD || "";
const API_TOKEN = process.env.API_TOKEN || "";
// Sessions stay valid across deploys; changing the password signs everyone out.
const SECRET = process.env.SESSION_SECRET ||
  crypto.createHash("sha256").update("bible-notes:" + PASSWORD + ":" + API_TOKEN).digest("hex");
const DAYS = 90;

if (!PASSWORD) console.warn("APP_PASSWORD is not set: nobody can sign in until it is.");

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(compression());
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (req.secure) res.setHeader("Strict-Transport-Security", "max-age=15552000");
  next();
});
// Before sign-in only the tiny login body is accepted; bigger bodies are parsed after the auth check.
app.use("/api/login", express.json({ limit: "10kb" }));

// ---- Auth: a signed cookie for the browser, a bearer token for scripts (Claude). ----
const sign = (v) => crypto.createHmac("sha256", SECRET).update(v).digest("base64url");
const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
function cookieValue(req, name) {
  const m = String(req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch (e) { return null; }
}
function signedIn(req) {
  const auth = req.headers.authorization || "";
  if (API_TOKEN && auth.startsWith("Bearer ") && same(auth.slice(7), API_TOKEN)) return true;
  const c = cookieValue(req, "bn_session");
  if (!c) return false;
  const [exp, sig] = c.split(".");
  return sig && same(sig, sign(exp)) && +exp > Date.now();
}
const tries = new Map();
app.post("/api/login", (req, res) => {
  const ip = req.ip;
  const t = tries.get(ip) || { n: 0, at: Date.now() };
  if (Date.now() - t.at > 15 * 60e3) { t.n = 0; t.at = Date.now(); }
  if (t.n >= 10) return res.status(429).json({ error: "Too many tries. Wait 15 minutes." });
  if (!PASSWORD || !same(String((req.body && req.body.password) || ""), PASSWORD)) {
    t.n++; tries.set(ip, t);
    return res.status(401).json({ error: "Wrong password." });
  }
  tries.delete(ip);
  const exp = String(Date.now() + DAYS * 864e5);
  res.setHeader("Set-Cookie", `bn_session=${exp}.${sign(exp)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${req.secure ? "; Secure" : ""}`);
  res.json({ ok: true });
});
app.post("/api/logout", (req, res) => {
  res.setHeader("Set-Cookie", "bn_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  res.json({ ok: true });
});
app.get("/api/me", (req, res) => res.json({ signedIn: signedIn(req) }));
app.get("/health", (req, res) => res.send("ok"));

app.use("/api", (req, res, next) => (signedIn(req) ? next() : res.status(401).json({ error: "Sign in first." })));
app.use("/api", express.json({ limit: "10mb" }));
// Greek/Hebrew text and lexicon never change between deploys of the data: let the browser keep them a day.
app.use(["/api/lang", "/api/word"], (req, res, next) => { res.setHeader("Cache-Control", "private, max-age=86400"); next(); });

// ---- API ----
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: "Something went wrong." });
});

app.get("/api/meta", wrap(async (req, res) => {
  const tags = await docs.tags();
  res.json({ sources: docs.CATEGORIES, books: Refs.BOOKS, tags, counts: await docs.counts(), topics: tags.filter((t) => !db.STRUCTURAL.test(t.tag)) });
}));
app.get("/api/book/:book", wrap(async (req, res) => {
  const book = +req.params.book;
  if (!(book >= 1 && book <= 66)) return res.status(404).json({ error: "No such book." });
  res.json({ book, name: Refs.name(book), chapters: Refs.chapters(book), counts: await docs.chapterCounts(book) });
}));
// ---- Original languages ----
// ---- Reading and connections ----
// Plain-text preview of a note: headings dropped, list/quote markers and **bold** marks removed.
const snip = (t, n = 180) => {
  const s = String(t || "").split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/^\s*(?:[-*>]|\d+\.)\s+/, ""))
    .join(" ").replace(/(^|[^\\])(\*\*?|__?)/g, "$1").replace(/\\([*#>\-\\.)])/g, "$1").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "..." : s;
};
app.get("/api/read/:book/:ch", wrap(async (req, res) => {
  const b = +req.params.book, c = +req.params.ch;
  if (!(b >= 1 && b <= 66) || !(c >= 1 && c <= Refs.chapters(b))) return res.status(404).json({ error: "No such chapter." });
  res.json({
    book: b, ch: c, name: Refs.name(b), chapters: Refs.chapters(b), translation: (({ name, short }) => ({ name, short }))(english.which(b, c)),
    items: english.chapter(b, c) || [], notes: english.notes(b, c), words: align.chapter(b, c),
    docs: await docs.chapter(b, c), highlights: await db.highlights(b, c),
    fieldGuide: fg.forPassage(b, c, null, null), fgCounts: fg.verseCounts(b, c),
  });
}));
// Highlights: paint a range of a chapter with a color, or clear it (color null). Answers the chapter's highlights.
app.post("/api/highlights", wrap(async (req, res) => {
  const { book, ch, s: st, e, color } = req.body || {};
  if (!(book >= 1 && book <= 66) || !(ch >= 1 && ch <= Refs.chapters(book)) || !Number.isInteger(st) || !Number.isInteger(e) || st < 100000 || e > 17699999 || e <= st || !Number.isInteger(book) || !Number.isInteger(ch)) return res.status(400).json({ error: "Bad range." });
  res.json({ highlights: await db.setHighlight(book, ch, st, e, color || null) });
}));
app.get("/api/text/:book/:ch", (req, res) => {
  const b = +req.params.book, c = +req.params.ch, vs = +req.query.v || 0, ve = +req.query.ve || 0;
  res.json({ translation: english.which(b, c).short, text: vs ? english.verses(b, c, vs, ve) : "" });
});
// The King James wording of one verse (public domain). The cross-references (TSK) were made for the KJV,
// so their key words ("when", "that whosoever") are KJV words; the verse panel shows them in context.
let KJV = null;
app.get("/api/kjv/:book/:ch/:v", (req, res) => {
  if (!KJV) KJV = JSON.parse(require("zlib").gunzipSync(require("fs").readFileSync(require("path").join(__dirname, "english", "kjv.json.gz"))));
  const t = ((KJV[+req.params.book] || {})[+req.params.ch] || {})[+req.params.v];
  t ? res.json({ text: t }) : res.status(404).json({ error: "Not found." });
});
// Load a licensed translation, one book at a time: { chapters: { chapter: { items, notes, words } } }.
// The text goes only into the database; reading it needs a signed-in session or the API token.
app.put("/api/bible/nasb/:book", wrap(async (req, res) => {
  const b = +req.params.book, ch = (req.body && req.body.chapters) || {};
  if (!(b >= 1 && b <= 66) || !Object.keys(ch).length) return res.status(400).json({ error: "Bad request." });
  for (const [c, x] of Object.entries(ch)) {
    if (!(+c >= 1 && +c <= Refs.chapters(b)) || !Array.isArray(x.items)) return res.status(400).json({ error: "Bad chapter " + c });
  }
  const n = await db.saveBibleBook(english.NASB.key, b, ch);
  const total = await english.load(db);
  res.json({ saved: n, chapters: total });
}));
app.get("/api/bible", (req, res) => res.json({ main: english.main().short, nasbChapters: english.count() }));
// ---- Documents: each study is one document; its sections are filed under their verses ----
const docLite = (d) => ({ id: d.id, kind: d.kind, title: d.title, subtitle: d.subtitle, passage: d.passage, source: d.source, tags: d.tags,
  updated_at: d.updated_at, created_at: d.created_at, sections: d.sections, preview: snip(d.head, 200) });
app.get("/api/docs", wrap(async (req, res) => res.json({ docs: (await docs.list(req.query)).map(docLite) })));
app.get("/api/docs/:id", wrap(async (req, res) => {
  const d = await docs.get(+req.params.id);
  d ? res.json(d) : res.status(404).json({ error: "Not found." });
}));
app.post("/api/docs", wrap(async (req, res) => res.status(201).json(await docs.create(req.body || {}))));
app.post("/api/docs/bulk", wrap(async (req, res) => {
  const list = Array.isArray(req.body && req.body.docs) ? req.body.docs.slice(0, 200) : [];
  const ids = [];
  for (const d of list) ids.push((await docs.create(d)).id);
  res.status(201).json({ created: ids.length, ids });
}));
app.put("/api/docs/:id", (req, res) => docs.update(+req.params.id, req.body || {})
  .then((d) => (d ? res.json(d) : res.status(404).json({ error: "Not found." })))
  .catch((e) => { if (e.status !== 409) console.error(e); res.status(e.status || 500).json({ error: e.status ? e.message : "Something went wrong." }); }));
app.delete("/api/docs/:id", wrap(async (req, res) => ((await docs.remove(+req.params.id)) ? res.json({ ok: true }) : res.status(404).json({ error: "Not found." }))));

// Everything on one verse (or passage): your study sections, Field Guide pages, the verse text.
app.get("/api/verse/:book/:ch/:v", wrap(async (req, res) => {
  const b = +req.params.book, c = +req.params.ch, v = +req.params.v, ve = +req.query.ve || null;
  res.json({ label: Refs.format({ book: b, ch: c, vs: v, ve }), text: english.verses(b, c, v, ve), translation: english.which(b, c).short,
    sections: await docs.byRef({ book: b, ch: c, vs: v, ve }), fieldGuide: fg.forPassage(b, c, v, ve || v) });
}));

// One search box: a reference finds the sections on that passage; words search your studies,
// the Field Guide and the commentaries, and list the verses the topic keeps returning to.
app.get("/api/search", wrap(async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) return res.json({ kind: "empty" });
  const ref = Refs.parse(q);
  if (ref) {
    const text = ref.ch && ref.vs && !ref.ch2 ? english.verses(ref.book, ref.ch, ref.vs, ref.ve) : "";
    return res.json({ kind: "ref", ref, label: Refs.format(ref), text, translation: english.which(ref.book, ref.ch || 1).short, sections: await docs.byRef(ref),
      fieldGuide: ref.ch ? fg.forPassage(ref.book, ref.ch, ref.ch2 ? null : ref.vs, ref.ve) : [] });
  }
  const { hits } = await docs.byText(q);
  const fgPages = fg.search(q);
  const ids = [...new Set(hits.map((h) => h.doc))].slice(0, 30);
  const tally = new Map();
  if (ids.length) {
    const { rows } = await db.pool.query("SELECT book, chapter AS ch, vs, ve, main FROM doc_refs WHERE doc_id = ANY($1) AND vs IS NOT NULL", [ids]);
    for (const r of rows) {
      const k = [r.book, r.ch, r.vs, r.ve].join(".");
      const t = tally.get(k) || tally.set(k, { book: r.book, ch: r.ch, vs: r.vs, ve: r.ve, score: 0 }).get(k);
      t.score += r.main ? 3 : 1;
    }
  }
  for (const v of fg.versesOf(fgPages.map((p) => p.key))) {
    const k = [v.book, v.ch, v.vs, v.ve || null].join(".");
    const t = tally.get(k) || tally.set(k, { book: v.book, ch: v.ch, vs: v.vs, ve: v.ve || null, score: 0 }).get(k);
    t.score += 1;
  }
  const keyVerses = [...tally.values()].sort((a, b) => b.score - a.score).slice(0, 8)
    .map((t) => ({ ...t, label: Refs.format(t), text: snip(english.verses(t.book, t.ch, t.vs, t.ve && t.ve < 200 ? t.ve : null), 200) }));
  res.json({ kind: "text", q, hits, fieldGuide: fgPages, keyVerses, commentary: await db.searchCommentary(q, 12) });
}));

// ---- Commentary comparison (needs ANTHROPIC_API_KEY) ----
async function compareInput(b, c, v) {
  const groups = (await db.commentaryFor(b, c, v, v))
    .filter((g) => g.slug !== "tsk")
    .map((g) => ({ ...g, entries: g.entries.filter((e) => e.vs != null) }))
    .filter((g) => g.entries.length);
  return { groups, hash: compare.hashOf(groups) };
}
app.get("/api/compare/:book/:ch/:v", wrap(async (req, res) => {
  const b = +req.params.book, c = +req.params.ch, v = +req.params.v;
  const [cached, input] = await Promise.all([db.getCompare(b, c, v), compareInput(b, c, v)]);
  res.json({
    enabled: compare.enabled(), commentaries: input.groups.length,
    result: cached ? cached.result : null, stale: !!cached && cached.input_hash !== input.hash,
  });
}));
const comparing = new Map();
app.post("/api/compare/:book/:ch/:v", wrap(async (req, res) => {
  const b = +req.params.book, c = +req.params.ch, v = +req.params.v;
  if (!compare.enabled()) return res.status(400).json({ error: "Comparison isn't set up (no ANTHROPIC_API_KEY)." });
  const { groups, hash } = await compareInput(b, c, v);
  if (groups.length < 2) return res.status(400).json({ error: "Import at least two commentaries to compare." });
  const key = [b, c, v].join(".");
  if (!comparing.has(key)) {
    const label = Refs.format({ book: b, ch: c, vs: v });
    comparing.set(key, compare.generate({ label, verseText: english.verses(b, c, v), groups })
      .then(async (out) => { await db.saveCompare(b, c, v, hash, out.result, out.model); return out.result; })
      .finally(() => comparing.delete(key)));
  }
  try { res.json({ result: await comparing.get(key) }); }
  catch (e) { console.error("compare:", e.message); res.status(502).json({ error: e.message || "Comparison failed." }); }
}));

// ---- Commentary library ----
app.get("/api/commentaries", wrap(async (req, res) => res.json(await db.commentaries())));
app.get("/api/commentary/:book/:ch", wrap(async (req, res) => {
  const b = +req.params.book, c = +req.params.ch;
  const vs = req.query.v != null && req.query.v !== "" ? +req.query.v : null, ve = req.query.ve ? +req.query.ve : null;
  res.json({ commentaries: await db.commentaryFor(b, c, vs, ve), counts: vs == null ? await db.commentaryCounts(b, c) : undefined });
}));
// Library: what is loaded and what can be imported from the Free Use Bible API.
app.get("/api/library", wrap(async (req, res) => {
  const have = await db.commentaries();
  res.json({ commentaries: have, catalog: importer.CATALOG.map(({ source, sections, ...c }) => ({ ...c, kind: (db.KINDS[c.slug] || [])[0] || "", about: (db.KINDS[c.slug] || [])[1] || "" })), job: importer.status() });
}));
app.post("/api/library/import/:slug", (req, res) => {
  const r = importer.start(req.params.slug);
  r.error ? res.status(409).json(r) : res.status(202).json(r);
});
// Loading: create or update a commentary's details, then add entries in batches.
app.put("/api/commentaries/:slug", wrap(async (req, res) => {
  const m = { ...(req.body || {}), slug: String(req.params.slug).toLowerCase().replace(/[^a-z0-9-]/g, "") };
  if (!m.slug || !m.title) return res.status(400).json({ error: "A commentary needs a slug and title." });
  res.json(await db.upsertCommentary(m));
}));
app.post("/api/commentaries/:slug/entries", wrap(async (req, res) => {
  const entries = Array.isArray(req.body && req.body.entries) ? req.body.entries.slice(0, 5000) : [];
  const n = await db.addCommentaryEntries(req.params.slug, entries, !!(req.body && req.body.replace));
  n == null ? res.status(404).json({ error: "No such commentary." }) : res.status(201).json({ added: n });
}));
app.delete("/api/commentaries/:slug", wrap(async (req, res) => {
  (await db.deleteCommentary(req.params.slug)) ? res.json({ ok: true }) : res.status(404).json({ error: "Not found." });
}));

// ---- Field Guide (read-only, from the Evangelism repo) ----
app.get("/api/fg", (req, res) => res.json(fg.list()));
app.get("/api/fg/page/:section/:id", (req, res) => {
  const p = fg.page(req.params.section, req.params.id);
  p ? res.json(p) : res.status(404).json({ error: "Not in the Field Guide." });
});
app.get("/api/fg/passage/:book/:ch", (req, res) => {
  const b = +req.params.book, c = +req.params.ch;
  const vs = req.query.v ? +req.query.v : null, ve = req.query.ve ? +req.query.ve : null;
  res.json({ pages: fg.forPassage(b, c, vs, ve), counts: vs ? undefined : fg.verseCounts(b, c) });
});
app.post("/api/fg/refresh", wrap(async (req, res) => { await fg.load(); res.json(fg.status()); }));

app.get("/api/lang/:book/:ch", (req, res) => {
  const b = +req.params.book, c = +req.params.ch;
  if (!(b >= 1 && b <= 66)) return res.status(404).json({ error: "No such book." });
  const d = lang.chapter(b, c);
  d ? res.json(d) : res.status(404).json({ error: "No such chapter." });
});
app.get("/api/word/:strong", (req, res) => {
  const d = lang.word(String(req.params.strong).toUpperCase());
  d ? res.json(d) : res.status(404).json({ error: "Word not found." });
});
// Which verses of a chapter have notes (for the study view).
app.post("/api/reindex", wrap(async (req, res) => res.json({ docs: await docs.reindex() })));

// ---- Export: everything, as JSON or Markdown ----
app.get("/api/export.json", wrap(async (req, res) => {
  res.setHeader("Content-Disposition", `attachment; filename="bible-notes-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exported: new Date().toISOString(), docs: await docs.all(), highlights: await db.allHighlights() });
}));
app.get("/api/export.md", wrap(async (req, res) => {
  const list = await docs.all();
  const md = list.map((d) => [`# ${d.title || "(untitled)"}`, d.subtitle ? `*${d.subtitle}*` : "",
    [d.passage && `Passage: ${d.passage}`, `Source: ${d.source}`, d.tags.length && `Tags: ${d.tags.join(", ")}`, `Updated: ${new Date(d.updated_at).toISOString().slice(0, 10)}`].filter(Boolean).join(" | "),
    "", d.body].filter((l, i) => l !== "" || i === 3).join("\n")).join("\n\n---\n\n");
  res.setHeader("Content-Type", "text/markdown; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="darash-${new Date().toISOString().slice(0, 10)}.md"`);
  res.send(`Darash export, ${new Date().toISOString().slice(0, 10)}: ${list.length} studies and notes.\n\n${md}\n`);
}));

app.all("/api/*", (req, res) => res.status(404).json({ error: "Not found." }));

// ---- The app itself ----
app.use(express.static(path.join(__dirname, "public"), { maxAge: 0, index: "index.html" }));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

// Errors (bad JSON and the like): a short message, never a stack trace.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status === 413 ? "Too large." : status < 500 ? "Bad request." : "Something went wrong." });
});

fg.start();
db.migrate().then(() => docs.migrate()).then(() => english.load(db)).then((n) => n && console.log(`NASB 1995: ${n} chapters`))
  .then(() => app.listen(PORT, () => console.log(`Darash listening on ${PORT}`)))
  .catch((e) => { console.error("Database setup failed:", e); process.exit(1); });
