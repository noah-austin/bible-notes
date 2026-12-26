// Checks that the JS word regex the app would use gives the same word counts as the build, and every span is in range.
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const app = process.argv[2] || path.join(__dirname, ".."), dir = process.argv[3] || path.join(app, "align");
const WORD = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu;
const load = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString("utf8"));
const lex = load(path.join(app, "lang/lexicon.json.gz"));
let verses = 0, bad = 0, noAlign = [], entries = 0, badW = 0, uncovered = 0, words = 0;
for (let b = 1; b <= 66; b++) {
  const eng = load(path.join(app, `english/${b}.json.gz`)), al = load(path.join(dir, `${b}.json.gz`)), lang = load(path.join(app, `lang/text/${b}.json.gz`));
  for (const c of Object.keys(eng)) for (const it of eng[c]) {
    if (it[0] !== "v") continue;
    verses++;
    const w = it[2].match(WORD) || [], es = (al[c] || {})[it[1]];
    words += w.length;
    if (!es) { noAlign.push(`${b} ${c}:${it[1]} ${it[2]}`); continue; }
    const cov = new Set();
    for (const e of es) {
      entries++;
      if (e[0] < 0 || e[1] >= w.length || e[0] > e[1] || !lex[e[2]]) bad++;
      if (e.length > 3) { const lw = ((lang[c] || {})[it[1]] || [])[e[3]]; if (!lw || lw[3] !== e[2]) badW++; }
      for (let i = e[0]; i <= e[1]; i++) cov.add(i);
    }
    uncovered += w.length - cov.size;
  }
}
console.log({ verses, words, entries, badSpans: bad, badLangIndex: badW, untaggedWords: uncovered, versesWithoutAlignment: noAlign });
