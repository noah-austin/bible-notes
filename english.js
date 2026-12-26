// English reading text: the Berean Standard Bible (public domain), built by tools/build_english.py.
// Stands in until NASB 1995 permission arrives; the format is the same for any translation.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const DIR = path.join(__dirname, "english");
const NAME = "Berean Standard Bible";
const SHORT = "BSB";
const books = new Map();

function book(b) {
  if (books.has(b)) return books.get(b);
  const file = path.join(DIR, `${b}.json.gz`);
  const t = fs.existsSync(file) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString("utf8")) : {};
  books.set(b, t);
  if (books.size > 12) books.delete(books.keys().next().value);
  return t;
}
const clean = (t) => String(t || "").replace(/\n{2,}/g, "\n").trim();

// Items for a chapter: ["h", heading], ["p"], ["v", n, text].
function chapter(b, c) {
  const items = book(b)[String(c)];
  return items ? items.map((x) => (x[0] === "v" ? ["v", x[1], clean(x[2])] : x)) : null;
}

// Text of one verse or a range in a chapter (for verse sheets, key verses, previews).
function verses(b, c, vs, ve) {
  const items = book(b)[String(c)] || [];
  const out = items.filter((x) => x[0] === "v" && x[1] >= vs && x[1] <= (ve || vs)).map((x) => clean(x[2]).replace(/\n/g, " "));
  return out.join(" ");
}

module.exports = { NAME, SHORT, chapter, verses };
