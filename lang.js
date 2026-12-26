// Original-language data (STEPBible, CC BY 4.0): Greek NT and Hebrew OT word by word, lexicon, grammar, word index.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const DIR = path.join(__dirname, "lang");
const load = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString("utf8"));
let LEX = null, MORPH = null, INDEX = null;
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

// A chapter: verses with their words, plus the dictionary forms and grammar used, so the page needs one request.
function chapter(b, c) {
  const ch = book(b)[c];
  if (!ch) return null;
  const L = lex(), M = morph();
  const lexUsed = {}, morphUsed = {};
  const verses = Object.keys(ch).map(Number).sort((x, y) => x - y).map((v) => {
    const words = ch[v].map(([w, tr, gloss, strong, code, lemma]) => {
      if (strong && L[strong] && !lexUsed[strong]) lexUsed[strong] = { lemma: L[strong][0], translit: L[strong][1], gloss: L[strong][2], uses: L[strong][4] };
      if (code && !morphUsed[code]) morphUsed[code] = M[code] || "";
      return { w, tr, gloss, strong, code, lemma };
    });
    return { v, words };
  });
  return { book: b, ch: c, lang: b <= 39 ? "hebrew" : "greek", verses, lex: lexUsed, morph: morphUsed };
}

// One dictionary entry and every verse it appears in.
function word(strong) {
  const e = lex()[strong];
  if (!e) return null;
  const refs = (index()[strong] || []).map((r) => r.split(".").map(Number));
  return { strong, lemma: e[0], translit: e[1], gloss: e[2], definition: e[3], uses: refs.length, refs };
}

// Grammar code to plain parsing, e.g. "V-AAM-2P" -> "Verb; Tense=Aorist; ..."
const parse = (code) => morph()[code] || "";

module.exports = { chapter, word, parse };
