// Field Guide connection: loads the owner's evangelism site content (github.com/noah-austin/Evangelism)
// and files every Answer, Conviction, gospel step and Reason to Believe under the verses it cites.
// The Field Guide stays the one place this content is edited; Darash only reads it.
const Refs = require("./public/refs.js");

const REPO_RAW = process.env.FIELD_GUIDE_RAW || "https://raw.githubusercontent.com/noah-austin/Evangelism/main/";
const SITE = process.env.FIELD_GUIDE_URL || "";
const FILES = ["verses", "objections", "convictions", "paths", "evidence"];
const REFRESH_MS = 30 * 60 * 1000;

// Sections Darash shows, with the field that holds each item's short description.
const SECTIONS = {
  objections: { title: "Answers", list: "objections", cats: "objectionCategories" },
  convictions: { title: "My Convictions", list: "convictions", cats: "convictionCategories" },
  paths: { title: "The Gospel", list: "paths" },
  evidence: { title: "Reasons to Believe", list: "evidence" },
};

let state = { data: null, loadedAt: null, error: null, items: new Map(), refIndex: [], verseText: {} };

async function fetchText(url) {
  const res = await fetch(url, { headers: { "Cache-Control": "no-cache" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

// The data files assign to window.DATA. They are evaluated in a separate Node process with an empty
// environment and the permission model on (no file system, no child processes), so a bad push to the
// Field Guide repo can't read this server's secrets.
const { spawn } = require("child_process");
const [MAJOR, MINOR] = process.versions.node.split(".").map(Number);
const PERM_FLAG = MAJOR > 23 || (MAJOR === 23 && MINOR >= 5) ? "--permission" : "--experimental-permission";
const CHILD = `
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
    const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
  for (const [name, code] of JSON.parse(input)) vm.runInContext(code, ctx, { filename: name + ".js", timeout: 2000 });
  process.stdout.write(JSON.stringify(ctx.DATA || {}));
});`;
function evaluate(sources) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [PERM_FLAG, "--no-warnings", "-e", CHILD], { env: {}, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 15000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error("Field Guide data failed to load: " + err.split("\n").slice(0, 3).join(" ")));
      try { resolve(JSON.parse(out)); } catch (e) { reject(e); }
    });
    child.stdin.end(JSON.stringify(sources));
  });
}

// Every [[Ref]] in any text field, plus "verses" arrays, anywhere inside an item.
function refsIn(item) {
  const found = new Set();
  (function walk(v, key) {
    if (typeof v === "string") {
      if (key === "verses") found.add(v);
      for (const m of v.matchAll(/\[\[([^\]]+)\]\]/g)) found.add(m[1].trim());
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  })(item, "");
  return [...found];
}

function parseRef(ref) {
  const r = Refs.extract(ref)[0];
  return r ? { book: r.book, ch: r.ch, vs: r.vs, ve: r.ve } : null;
}

function build(data) {
  const items = new Map();
  const refIndex = [];
  for (const [sec, cfg] of Object.entries(SECTIONS)) {
    for (const it of data[cfg.list] || []) {
      const key = `${sec}/${it.id}`;
      const refs = refsIn(it);
      const title = sec === "objections" ? it.title : it.title;
      items.set(key, { section: sec, id: it.id, title, topic: it.topic || "", category: it.category || "", refs });
      for (const ref of refs) {
        const r = parseRef(ref);
        if (r) refIndex.push({ key, ref, ...r });
      }
    }
  }
  const verseText = {};
  for (const v of data.verses || []) verseText[v.ref] = { text: v.text, tag: v.tag || "" };
  return { items, refIndex, verseText };
}

async function load() {
  try {
    const sources = await Promise.all(FILES.map(async (f) => [f, await fetchText(`${REPO_RAW}data/${f}.js`)]));
    const data = await evaluate(sources);
    state = { data, loadedAt: new Date(), error: null, ...build(data) };
    console.log(`Field Guide loaded: ${state.items.size} pages, ${state.refIndex.length} verse links`);
  } catch (e) {
    state.error = e.message;
    console.error("Field Guide load failed:", e.message);
  }
}

function start() {
  load();
  setInterval(load, REFRESH_MS).unref();
}

const overlaps = (e, book, ch, vs, ve) =>
  e.book === book && e.ch === ch &&
  (vs == null || e.vs == null || (e.vs <= (ve || vs) && (e.ve || e.vs) >= vs));

function summary(key, extra) {
  const it = state.items.get(key);
  return it ? { key, section: it.section, id: it.id, title: it.title, topic: it.topic, category: it.category, ...extra } : null;
}

// Field Guide pages that cite a passage. With a chapter only, also lists which verses each cites.
function forPassage(book, ch, vs, ve) {
  const hits = new Map();
  for (const e of state.refIndex) {
    if (!overlaps(e, book, ch, vs, ve)) continue;
    if (!hits.has(e.key)) hits.set(e.key, new Set());
    hits.get(e.key).add(e.ref);
  }
  return [...hits].map(([key, refs]) => summary(key, { refs: [...refs] })).filter(Boolean);
}

// For a chapter: { verse: count of Field Guide pages } ("0" = cites the whole chapter).
function verseCounts(book, ch) {
  const out = {};
  const seen = new Set();
  for (const e of state.refIndex) {
    if (e.book !== book || e.ch !== ch) continue;
    const from = e.vs || 0, to = e.vs ? e.ve || e.vs : 0;
    for (let v = from; v <= to; v++) {
      const k = v + "|" + e.key;
      if (seen.has(k)) continue;
      seen.add(k);
      out[v] = (out[v] || 0) + 1;
    }
  }
  return out;
}

function list() {
  if (!state.data) return { error: state.error || "The Field Guide hasn't loaded yet.", sections: [] };
  return {
    site: SITE,
    loadedAt: state.loadedAt,
    sections: Object.entries(SECTIONS).map(([sec, cfg]) => ({
      id: sec,
      title: cfg.title,
      categories: cfg.cats ? state.data[cfg.cats] || [] : [],
      items: (state.data[cfg.list] || []).map((it) => ({
        id: it.id,
        title: it.title,
        topic: it.topic || "",
        category: it.category || "",
        summary: it.oneLiner || it.summary || "",
      })),
    })),
  };
}

// One page, with the text of every verse it cites (from the Field Guide's checked NASB 1995 verses).
function page(sec, id) {
  if (!state.data || !SECTIONS[sec]) return null;
  const item = (state.data[SECTIONS[sec].list] || []).find((x) => x.id === id);
  if (!item) return null;
  const verses = {};
  for (const ref of refsIn(item)) if (state.verseText[ref]) verses[ref] = state.verseText[ref];
  // Titles for {{Label|section/id}} links that Darash can open.
  return { section: sec, sectionTitle: SECTIONS[sec].title, site: SITE, item, verses };
}

// Topic search over every page's full text. Titles, topics and "also asked" weigh most, then summaries,
// then the body. Words are matched loosely (faith/faithful, judge/judging). All words must appear somewhere.
const STOP = new Set("the and for are but not you your with that this what why how who does did can was were has have from about into its it's they them their there then than when will would should could just like dont doesnt isnt".split(" "));
const stem = (w) => w.replace(/'s$/, "").replace(/(ing|ers|er|ed|es|s|ly|ful)$/, "").slice(0, 7);
function wordsOf(q) {
  return [...new Set(String(q).toLowerCase().replace(/[‘’']/g, "").match(/[a-z0-9]+/g) || [])]
    .filter((w) => w.length > 2 && !STOP.has(w));
}
function textOf(v) {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(textOf).join(" ");
  if (v && typeof v === "object") return Object.values(v).map(textOf).join(" ");
  return "";
}
function search(q, limit = 15) {
  if (!state.data) return [];
  const words = wordsOf(q);
  if (!words.length) return [];
  const stems = words.map(stem);
  const out = [];
  for (const [sec, cfg] of Object.entries(SECTIONS)) {
    for (const it of state.data[cfg.list] || []) {
      if (!it._idx) {
        const low = (x) => String(x || "").toLowerCase().replace(/[‘’']/g, "");
        it._idx = {
          top: low([it.title, it.topic, (it.alsoAsked || []).join(" ")].join(" ")),
          mid: low([it.oneLiner, it.summary, it.lead, it.inBrief, it.category].join(" ")),
          all: low(textOf(it)),
        };
      }
      const ix = it._idx;
      let score = 0, hits = 0;
      stems.forEach((st) => {
        const rx = new RegExp("\\b" + st.replace(/[^a-z0-9]/g, ""));
        const inTop = rx.test(ix.top), inMid = rx.test(ix.mid);
        const n = (ix.all.match(new RegExp(rx.source, "g")) || []).length;
        if (inTop || inMid || n) hits++;
        score += (inTop ? 6 : 0) + (inMid ? 3 : 0) + Math.min(n, 6) * 0.5;
      });
      if (hits === stems.length) out.push({ score, s: summary(`${sec}/${it.id}`, { score }) });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.s);
}

// Verses a set of Field Guide pages cite, most-cited first.
function versesOf(keys) {
  const count = new Map();
  for (const e of state.refIndex) {
    if (!keys.includes(e.key)) continue;
    const k = e.ref;
    if (!count.has(k)) count.set(k, { ref: e.ref, book: e.book, ch: e.ch, vs: e.vs, ve: e.ve, n: 0, pages: new Set() });
    const c = count.get(k);
    c.n++; c.pages.add(e.key);
  }
  return [...count.values()].map((c) => ({ ...c, pages: c.pages.size }));
}

const supported = (sec) => Object.prototype.hasOwnProperty.call(SECTIONS, sec);

module.exports = { start, load, list, page, forPassage, verseCounts, search, versesOf, supported, status: () => ({ loadedAt: state.loadedAt, error: state.error, pages: state.items.size }) };
