// Original-language data (STEPBible, CC BY 4.0): Greek NT and Hebrew OT word by word, lexicon, grammar, word index.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const DIR = path.join(__dirname, "lang");
const load = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString("utf8"));
let LEX = null, MORPH = null, INDEX = null, STRONGS = null, SLEM = null;
const books = new Map(); // book -> parsed text, most recently used kept

function book(b) {
  if (books.has(b)) {
    const t = books.get(b);
    books.delete(b); books.set(b, t);
    return t;
  }
  const t = load(`text/${b}.json.gz`);
  books.set(b, t);
  if (books.size > 8) books.delete(books.keys().next().value);
  return t;
}
const lex = () => (LEX = LEX || load("lexicon.json.gz"));
const morph = () => (MORPH = MORPH || load("morph.json.gz"));
const index = () => (INDEX = INDEX || load("index.json.gz"));
// Strong's own short definition (1890, public domain; built by tools/build_strongs.py). STEPBible's numbers add a
// letter where Strong's lumped words together ("H7462A"); Strong's entry is used only when its word is the same one.
const bare = (w) => String(w || "").normalize("NFD").replace(/[\u0300-\u036f\u0591-\u05c7\u05be\s-]/g, "").toLowerCase();
function strongs(strong) {
  if (!STRONGS) {
    STRONGS = load("strongs.json.gz");
    const g = (b) => JSON.parse(fs.readFileSync(path.join(DIR, b), "utf8"));
    SLEM = fs.existsSync(path.join(DIR, "strongs-lemmas.json")) ? g("strongs-lemmas.json") : {};
  }
  const m = String(strong || "").match(/^([GH])0*(\d+)([A-Za-z]?)$/);
  if (!m) return null;
  const key = m[1] + m[2], e = STRONGS[key];
  if (!e || !e[0]) return null;
  const L = lex()[strong];
  if (m[3] && L && SLEM[key] && bare(SLEM[key]) !== bare(L[0])) return null;
  return { def: e[0], kjv: e[1], from: e[2], num: key };
}

// A chapter: verses with their words, plus the dictionary forms and grammar used, so the page needs one request.
function chapter(b, c) {
  const ch = book(b)[c];
  if (!ch) return null;
  const L = lex(), M = morph();
  const lexUsed = {}, morphUsed = {};
  const verses = Object.keys(ch).map(Number).sort((x, y) => x - y).map((v) => {
    const words = ch[v].map(([w, tr, gloss, strong, code, lemma]) => {
      if (strong && L[strong] && !lexUsed[strong]) lexUsed[strong] = { lemma: L[strong][0], translit: L[strong][1], gloss: L[strong][2], uses: L[strong][4], strongs: strongs(strong) };
      if (code && !morphUsed[code]) morphUsed[code] = M[code] || "";
      return { w, tr, gloss, strong, code, lemma };
    });
    return { v, words };
  });
  return { book: b, ch: c, lang: b <= 39 ? "hebrew" : "greek", verses, lex: lexUsed, morph: morphUsed };
}

// One dictionary entry and every verse it appears in.
function word(strong) {
  // "H7462" or "G26" (a plain Strong's number) finds the first matching entry ("H7462A", "G0026").
  if (!lex()[strong]) { const m = String(strong).match(/^([GH])0*(\d+)$/); if (m) strong = Object.keys(lex()).find((k) => k.replace(/^([GH])0*(\d+).*$/, "$1$2") === m[1] + m[2]) || strong; }
  const e = lex()[strong];
  if (!e) return null;
  const refs = (index()[strong] || []).map((r) => r.split(".").map(Number));
  return { strong, lemma: e[0], translit: e[1], gloss: e[2], definition: e[3], uses: refs.length, refs, strongs: strongs(strong) };
}

// Grammar code to plain parsing, e.g. "V-AAM-2P" -> "Verb; Tense=Aorist; ..."
const parse = (code) => morph()[code] || "";

module.exports = { chapter, word, parse };
