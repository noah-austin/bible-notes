// English reading text. The NASB 1995 (used by permission of The Lockman Foundation) is kept in the
// database (table bible_text, loaded at start by load()) and never in this public repository. Any chapter
// it lacks falls back to the Berean Standard Bible (public domain) in english/, built by tools/build_english.py.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const DIR = path.join(__dirname, "english");
const BSB = { name: "Berean Standard Bible", short: "BSB" };
const NASB = { name: "New American Standard Bible 1995", short: "NASB 1995", key: "NASB1995" };
const books = new Map();
const nasb = new Map(); // "b:c" -> { items, notes, words }

// Load the licensed text from the database (db.bibleRows). Safe to call again after an upload.
async function load(db) {
  const rows = await db.bibleRows(NASB.key);
  nasb.clear();
  for (const r of rows) nasb.set(r.book + ":" + r.chapter, { items: r.items, notes: r.notes || {}, words: r.words || null });
  return nasb.size;
}
const has = (b, c) => nasb.has(b + ":" + c);
const which = (b, c) => (has(b, c) ? NASB : BSB);
const items = (b, c) => (has(b, c) ? nasb.get(b + ":" + c).items : book(b)[String(c)]);

function book(b) {
  if (books.has(b)) return books.get(b);
  const file = path.join(DIR, `${b}.json.gz`);
  const t = fs.existsSync(file) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString("utf8")) : {};
  books.set(b, t);
  if (books.size > 12) books.delete(books.keys().next().value);
  return t;
}
const clean = (t) => String(t || "").replace(/\n{2,}/g, "\n").trim();
// NASB text carries invisible marks (Unicode private use) for the reader: U+E000/U+E001 around words the
// translators supplied (italics), U+E002/U+E003 around the words of Jesus, U+E004 where a footnote is marked
// (the n-th mark in a verse, its psalm title first, is notes[v][n]). Plain text (quotes, previews) drops them.
const plain = (t) => String(t || "").replace(/[\ue000-\ue004]/g, "");

// Items for the reader: ["h", heading], ["s", psalm title], ["p"], ["v", n, text], with the marks above.
function chapter(b, c) {
  const it = items(b, c);
  return it ? it.map((x) => (x[0] === "v" ? ["v", x[1], clean(x[2])] : x)) : null;
}

// Text of one verse or a range in a chapter (for verse sheets, key verses, previews).
function verses(b, c, vs, ve) {
  const out = (items(b, c) || []).filter((x) => x[0] === "v" && x[1] >= vs && x[1] <= (ve || vs)).map((x) => plain(clean(x[2])).replace(/\n/g, " "));
  return out.join(" ");
}

// The translation's footnotes for a chapter: { verse: [note, ...] } (NASB only).
const notes = (b, c) => (has(b, c) ? nasb.get(b + ":" + c).notes : {});
// Word links built for the licensed text, or null (align.js then uses the BSB links).
const words = (b, c) => (has(b, c) ? nasb.get(b + ":" + c).words : undefined);
const main = () => (nasb.size ? NASB : BSB);

module.exports = { BSB, NASB, load, which, main, chapter, verses, notes, words, count: () => nasb.size,
  get SHORT() { return main().short; }, get NAME() { return main().name; } };
