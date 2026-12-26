// Imports public-domain (and openly licensed) commentaries into the commentary library.
// Source: the Free Use Bible API (bible.helloao.org), which publishes them chapter by chapter as JSON.
// Runs on the server, one commentary at a time, in the background.
const db = require("./db");
const lang = require("./lang");

// Real number of verses in a chapter, from the Greek/Hebrew text (the API's count is entries, not verses).
function lastVerse(book, ch) {
  try { const c = lang.chapter(book, ch); return c && c.verses.length ? Math.max(...c.verses.map((v) => v.v)) : 0; } catch (e) { return 0; }
}

const API = "https://bible.helloao.org/api/c/";

// Book codes in canonical order (index + 1 = Darash book number).
const CODES = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");

// What can be imported. "sections": entries cover a run of verses until the next entry starts.
const CATALOG = [
  { slug: "tyndale", source: "tyndale", title: "Tyndale Open Study Notes", short: "Tyndale", author: "Tyndale House Publishers", year: "2017",
    tradition: "Modern evangelical study notes", license: "CC BY-SA 4.0, Tyndale House Publishers", sort: 10 },
  { slug: "matthew-henry", source: "matthew-henry", title: "Matthew Henry's Commentary on the Whole Bible", short: "Matthew Henry", author: "Matthew Henry", year: "1706",
    tradition: "Puritan, devotional and practical", license: "Public domain", sort: 20, sections: true },
  { slug: "jfb", source: "jamieson-fausset-brown", title: "Jamieson, Fausset and Brown Commentary", short: "JFB", author: "Robert Jamieson, A. R. Fausset, David Brown", year: "1871",
    tradition: "Conservative, verse by verse", license: "Public domain", sort: 30 },
  { slug: "barnes", source: "barnes", title: "Barnes' Notes on the New Testament", short: "Barnes", author: "Albert Barnes", year: "1834",
    tradition: "Presbyterian, explanatory", license: "Public domain", sort: 40 },
  { slug: "keil-delitzsch", source: "keil-delitzsch", title: "Keil and Delitzsch Commentary on the Old Testament", short: "Keil & Delitzsch", author: "C. F. Keil and F. Delitzsch", year: "1866",
    tradition: "Conservative Lutheran, technical Hebrew", license: "Public domain", sort: 50 },
  { slug: "gill", source: "john-gill", title: "John Gill's Exposition of the Bible", short: "Gill", author: "John Gill", year: "1763",
    tradition: "Reformed Baptist, Jewish background", license: "Public domain", sort: 60 },
  { slug: "clarke", source: "adam-clarke", title: "Adam Clarke's Commentary", short: "Clarke", author: "Adam Clarke", year: "1831",
    tradition: "Methodist (Arminian), historical and linguistic", license: "Public domain", sort: 70 },
  { slug: "calvin", source: "john-calvin", title: "Calvin's Commentaries", short: "Calvin", author: "John Calvin", year: "1550s",
    tradition: "Reformed", license: "Public domain", sort: 80 },
  { slug: "tsk", source: "tsk", title: "Treasury of Scripture Knowledge (cross-references)", short: "Cross-references", author: "R. A. Torrey (ed.)", year: "1880s",
    tradition: "Cross-references for every verse", license: "Public domain", sort: 5 },
];

let job = null; // { slug, title, book, books, chapters, entries, startedAt, finishedAt, error }

async function getJSON(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

const text = (parts) => (Array.isArray(parts) ? parts : [parts])
  .map((p) => (typeof p === "string" ? p : p && p.text ? p.text : ""))
  .join("\n\n").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();

function chapterEntries(cfg, book, data) {
  const ch = data.chapter, out = [];
  if (ch.introduction && ch.introduction.trim()) out.push({ book, chapter: ch.number, vs: null, ve: null, heading: "Chapter introduction", body: text(ch.introduction) });
  const verses = (ch.content || []).filter((x) => x.type === "verse" && x.number);
  verses.forEach((x, i) => {
    const body = text(x.content);
    if (!body) return;
    let ve = null;
    if (cfg.sections) {
      const nextStart = verses[i + 1] ? verses[i + 1].number : lastVerse(book, ch.number) + 1;
      if (nextStart - 1 > x.number) ve = nextStart - 1;
    }
    out.push({ book, chapter: ch.number, vs: x.number, ve, heading: "", body });
  });
  return out;
}

async function run(cfg) {
  await db.upsertCommentary(cfg);
  const list = await getJSON(`${API}${cfg.source}/books.json`);
  const books = (list && list.books) || [];
  job.books = books.length;
  for (const b of books) {
    const book = CODES.indexOf(b.id) + 1;
    if (!book) continue;
    job.book = b.commonName || b.name;
    const entries = [];
    if (b.introduction && b.introduction.trim()) entries.push({ book, chapter: 1, vs: null, ve: null, heading: `Introduction to ${b.commonName || b.name}`, body: text(b.introduction) });
    const nums = Array.from({ length: b.numberOfChapters || 0 }, (_, i) => i + 1);
    // A few chapters at a time, to be polite to the source.
    for (let i = 0; i < nums.length; i += 4) {
      const got = await Promise.all(nums.slice(i, i + 4).map((c) => getJSON(`${API}${cfg.source}/${b.id}/${c}.json`)));
      for (const d of got) if (d && d.chapter) { entries.push(...chapterEntries(cfg, book, d)); job.chapters++; }
    }
    job.entries += await db.addCommentaryEntries(cfg.slug, entries, true);
    job.done = (job.done || 0) + 1;
  }
}

function start(slug) {
  if (job && !job.finishedAt) return { error: `Already importing ${job.title}.` };
  const cfg = CATALOG.find((c) => c.slug === slug);
  if (!cfg) return { error: "Unknown commentary." };
  job = { slug, title: cfg.short, book: "", books: 0, done: 0, chapters: 0, entries: 0, startedAt: new Date(), finishedAt: null, error: null };
  run(cfg).catch((e) => { job.error = e.message; console.error("Commentary import failed:", e.message); })
    .finally(() => { job.finishedAt = new Date(); });
  return { started: true, job };
}

module.exports = { CATALOG, start, status: () => job, _chapterEntries: chapterEntries };
