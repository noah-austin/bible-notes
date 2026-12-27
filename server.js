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

// ---- Notes API ----
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: "Something went wrong." });
});
const opts = (q) => ({ source: q.source || "", tag: q.tag || "", study: q.study || "", limit: q.limit });

app.get("/api/meta", wrap(async (req, res) => {
  const tags = await docs.tags();
  res.json({ sources: docs.CATEGORIES, books: Refs.BOOKS, tags, counts: await docs.counts(), topics: tags.filter((t) => !db.STRUCTURAL.test(t.tag)) });
}));
app.get("/api/notes", wrap(async (req, res) => {
  if (req.query.q && String(req.query.q).trim()) {
    const out = await db.search(req.query.q, opts(req.query));
    if (!req.query.source && !req.query.tag) {
      out.fieldGuide = out.kind === "ref"
        ? (out.ref.ch ? fg.forPassage(out.ref.book, out.ref.ch, out.ref.ch2 ? null : out.ref.vs, out.ref.ve) : [])
        : fg.search(req.query.q);
      if (out.kind === "text") {
        out.commentary = await db.searchCommentary(String(req.query.q).trim(), 15);
        out.keyVerses = await keyVerses(out.notes.slice(0, 40), out.fieldGuide);
      }
    }
    return res.json(out);
  }
  res.json({ kind: "recent", notes: await db.list(opts(req.query)) });
}));
app.get("/api/notes/:id", wrap(async (req, res) => {
  const n = await db.get(+req.params.id);
  if (!n) return res.status(404).json({ error: "Not found." });
  // Where the note sits in its study: part x of y, with the parts before and after it.
  if (n.study) {
    const parts = (await db.studyNotes(n.study)).map((x) => ({ id: x.id, title: x.title, passage: x.passage }));
    const i = parts.findIndex((x) => x.id === n.id);
    n.studyNav = { index: i + 1, total: parts.length, prev: parts[i - 1] || null, next: parts[i + 1] || null };
  }
  res.json(n);
}));
app.post("/api/notes", wrap(async (req, res) => {
  const body = req.body || {};
  if (!String(body.body || "").trim() && !String(body.title || "").trim()) return res.status(400).json({ error: "A note needs a title or text." });
  res.status(201).json(await db.create(body));
}));
// Many notes at once, e.g. transcribed pages: { notes: [ {title, passage, body, source, tags}, ... ] }
app.post("/api/notes/bulk", wrap(async (req, res) => {
  const list = Array.isArray(req.body && req.body.notes) ? req.body.notes.slice(0, 500) : [];
  const ids = [];
  for (const n of list) if (String(n.body || n.title || "").trim()) ids.push((await db.create(n)).id);
  res.status(201).json({ created: ids.length, ids });
}));
app.put("/api/notes/:id", wrap(async (req, res) => {
  const n = await db.update(+req.params.id, req.body || {});
  n ? res.json(n) : res.status(404).json({ error: "Not found." });
}));
app.delete("/api/notes/:id", wrap(async (req, res) => {
  (await db.remove(+req.params.id)) ? res.json({ ok: true }) : res.status(404).json({ error: "Not found." });
}));
app.get("/api/chapter/:book/:ch", wrap(async (req, res) => {
  const book = +req.params.book, ch = +req.params.ch;
  if (!(book >= 1 && book <= 66 && ch >= 1 && ch <= Refs.chapters(book))) return res.status(404).json({ error: "No such chapter." });
  res.json({ book, ch, name: Refs.name(book), chapters: Refs.chapters(book), notes: await db.chapter(book, ch) });
}));
app.get("/api/book/:book", wrap(async (req, res) => {
  const book = +req.params.book;
  if (!(book >= 1 && book <= 66)) return res.status(404).json({ error: "No such book." });
  res.json({ book, name: Refs.name(book), chapters: Refs.chapters(book), counts: await db.counts(book) });
}));
// ---- Original languages ----
// ---- Reading and connections ----
// Plain-text preview of a note: headings dropped, list/quote markers and **bold** marks removed.
const snip = (t, n = 180) => {
  const s = String(t || "").split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/^\s*(?:[-*>]|\d+\.)\s+/, ""))
    .join(" ").replace(/\*\*?|__?/g, "").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "..." : s;
};
const lite = (n) => ({ id: n.id, title: n.title, passage: n.passage, source: n.source, tags: n.tags, study: n.study, part: n.part, updated_at: n.updated_at, snippet: snip(n.body) });

// The verses a topic keeps coming back to: cited by your matching notes (weighted) and matching Field Guide pages.
async function keyVerses(notes, fgPages) {
  const tally = new Map();
  const add = (r, w, kind) => {
    if (r.vs == null) return;
    const ve = r.ve && r.ve < 200 ? r.ve : null;
    const k = [r.book, r.ch, r.vs, ve].join(".");
    if (!tally.has(k)) tally.set(k, { book: r.book, ch: r.ch, vs: r.vs, ve, score: 0, notes: 0, fg: 0 });
    const t = tally.get(k);
    t.score += w; t[kind]++;
  };
  for (const r of await db.refsOf(notes.map((n) => n.id))) add(r, r.main ? 3 : 2, "notes");
  for (const v of fg.versesOf((fgPages || []).map((p) => p.key))) add(v, 1 + v.pages, "fg");
  return [...tally.values()].sort((a, b) => b.score - a.score).slice(0, 10)
    .map((t) => ({ ...t, label: Refs.format(t), text: snip(english.verses(t.book, t.ch, t.vs, t.ve), 220) }));
}

app.get("/api/read/:book/:ch", wrap(async (req, res) => {
  const b = +req.params.book, c = +req.params.ch;
  if (!(b >= 1 && b <= 66) || !(c >= 1 && c <= Refs.chapters(b))) return res.status(404).json({ error: "No such chapter." });
  res.json({
    book: b, ch: c, name: Refs.name(b), chapters: Refs.chapters(b), translation: { name: english.NAME, short: english.SHORT },
    items: english.chapter(b, c) || [], words: align.chapter(b, c),
    docs: await docs.chapter(b, c),
    fieldGuide: fg.forPassage(b, c, null, null), fgCounts: fg.verseCounts(b, c),
  });
}));
app.get("/api/text/:book/:ch", (req, res) => {
  const b = +req.params.book, c = +req.params.ch, vs = +req.query.v || 0, ve = +req.query.ve || 0;
  res.json({ translation: english.SHORT, text: vs ? english.verses(b, c, vs, ve) : "" });
});
app.get("/api/notes/:id/connected", wrap(async (req, res) => {
  const c = await db.connected(+req.params.id);
  if (!c) return res.status(404).json({ error: "Not found." });
  const main = c.note.refs.filter((r) => r.main);
  const refs = (main.length ? main : c.note.refs).slice(0, 6);
  const seen = new Set(), pages = [];
  for (const r of refs) for (const p of fg.forPassage(r.book, r.ch, r.vs, r.ve && r.ve < 200 ? r.ve : r.vs)) if (!seen.has(p.key)) { seen.add(p.key); pages.push(p); }
  // Field Guide pages on the same topic (by title and tags), not already listed.
  const topical = fg.search([c.note.title, ...c.note.tags].join(" "), 6).filter((p) => !seen.has(p.key));
  res.json({
    sameVerses: c.sameVerses.map((n) => ({ ...lite(n), on: Refs.format({ book: n.book, ch: n.ch, vs: n.vs, ve: n.ve }) })),
    sameTags: c.sameTags.map((n) => ({ ...lite(n), shared: n.shared })),
    fieldGuide: pages, fieldGuideTopic: c.note.title || c.note.tags.length ? topical : [],
    passageText: main[0] && main[0].vs ? { label: Refs.format(main[0]), text: english.verses(main[0].book, main[0].ch, main[0].vs, main[0].ve && main[0].ve < 200 ? main[0].ve : null) } : null,
  });
}));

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
  res.json({ label: Refs.format({ book: b, ch: c, vs: v, ve }), text: english.verses(b, c, v, ve), translation: english.SHORT,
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
    return res.json({ kind: "ref", ref, label: Refs.format(ref), text, translation: english.SHORT, sections: await docs.byRef(ref),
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

// ---- Studies (previous version): notes that belong together, in order ----
app.get("/api/studies", wrap(async (req, res) => res.json(await db.studies())));
app.get("/api/studies/:name", wrap(async (req, res) => {
  const notes = await db.studyNotes(String(req.params.name));
  notes.length ? res.json({ name: req.params.name, ...(await db.studyInfo(String(req.params.name))), notes }) : res.status(404).json({ error: "No such study." });
}));
app.put("/api/studies/:name", wrap(async (req, res) => {
  const b = req.body || {};
  const name = b.name !== undefined ? await db.renameStudy(String(req.params.name), b.name) : String(req.params.name);
  if (!name) return res.status(400).json({ error: "A study needs a name." });
  if (b.subtitle !== undefined) await db.setSubtitle(name, b.subtitle);
  res.json({ name });
}));
app.put("/api/studies/:name/order", wrap(async (req, res) => {
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number).filter(Boolean).slice(0, 1000) : [];
  await db.orderStudy(String(req.params.name), ids);
  res.json({ ok: true });
}));

// ---- Notes library ----
app.get("/api/notes-overview", wrap(async (req, res) => {
  const o = await db.overview();
  res.json({ ...o, books: o.books.map((b) => ({ ...b, name: Refs.name(b.book) })), tags: (await db.tags()).filter((t) => !db.STRUCTURAL.test(t.tag)) });
}));
app.get("/api/book/:book/notes", wrap(async (req, res) => {
  const b = +req.params.book;
  if (!(b >= 1 && b <= 66)) return res.status(404).json({ error: "No such book." });
  const rows = await db.bookNotes(b);
  res.json({ book: b, name: Refs.name(b), notes: rows.map((n) => ({ ...lite(n), refs: n.refs, at: { ch: n.at_ch, vs: n.at_vs, ve: n.at_ve, main: n.at_main } })) });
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
  res.json({ commentaries: have, catalog: importer.CATALOG.map(({ source, sections, ...c }) => c), job: importer.status() });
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
app.get("/api/verse-counts/:book/:ch", wrap(async (req, res) => res.json(await db.verseCounts(+req.params.book, +req.params.ch))));
app.post("/api/reindex", wrap(async (req, res) => res.json({ notes: await db.reindex(), docs: await docs.reindex() })));

// ---- Export: everything, as JSON or Markdown ----
app.get("/api/export.json", wrap(async (req, res) => {
  res.setHeader("Content-Disposition", `attachment; filename="bible-notes-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exported: new Date().toISOString(), docs: await docs.all(), notes: await db.all() });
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
db.migrate().then(() => docs.migrate())
  .then(() => app.listen(PORT, () => console.log(`Darash listening on ${PORT}`)))
  .catch((e) => { console.error("Database setup failed:", e); process.exit(1); });
