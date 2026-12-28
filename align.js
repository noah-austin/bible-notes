// English-to-original word links for the reading text (tap an English word, see the Greek or Hebrew).
// Data in align/{book}.json.gz, built by tools/build_align.py. Missing data just means no word links.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const lang = require("./lang");

const DIR = path.join(__dirname, "align");
const books = new Map();
function book(b) {
  if (books.has(b)) return books.get(b);
  const f = path.join(DIR, `${b}.json.gz`);
  const t = fs.existsSync(f) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString("utf8")) : null;
  books.set(b, t);
  if (books.size > 12) books.delete(books.keys().next().value);
  return t;
}
// { verses: { v: [[startWord, endWord, strong], ...] } } or null.
function chapter(b, c) {
  // When the chapter is shown in the NASB, use the links built for its wording (english.words).
  const own = require("./english").words(b, c);
  if (own !== undefined) return own ? { verses: own } : null;
  const t = book(b);
  return t && t[String(c)] ? { verses: t[String(c)] } : null;
}
module.exports = { chapter, available: () => fs.existsSync(DIR) };
