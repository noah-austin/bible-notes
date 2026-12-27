// Bible reference parsing, shared by the server (require) and the browser (window.Refs).
// parse(q): a search query like "rom 8:28", "Romans 8", "Matthew 8-10", "1 cor 15:3-4".
// extract(text): every reference written in a note, e.g. "see Rom 8:28, 31; 9:1 and John 3".
(function (root) {
  const BOOKS = [
    ["Genesis", 50], ["Exodus", 40], ["Leviticus", 27], ["Numbers", 36], ["Deuteronomy", 34], ["Joshua", 24],
    ["Judges", 21], ["Ruth", 4], ["1 Samuel", 31], ["2 Samuel", 24], ["1 Kings", 22], ["2 Kings", 25],
    ["1 Chronicles", 29], ["2 Chronicles", 36], ["Ezra", 10], ["Nehemiah", 13], ["Esther", 10], ["Job", 42],
    ["Psalms", 150], ["Proverbs", 31], ["Ecclesiastes", 12], ["Song of Solomon", 8], ["Isaiah", 66],
    ["Jeremiah", 52], ["Lamentations", 5], ["Ezekiel", 48], ["Daniel", 12], ["Hosea", 14], ["Joel", 3],
    ["Amos", 9], ["Obadiah", 1], ["Jonah", 4], ["Micah", 7], ["Nahum", 3], ["Habakkuk", 3], ["Zephaniah", 3],
    ["Haggai", 2], ["Zechariah", 14], ["Malachi", 4], ["Matthew", 28], ["Mark", 16], ["Luke", 24], ["John", 21],
    ["Acts", 28], ["Romans", 16], ["1 Corinthians", 16], ["2 Corinthians", 13], ["Galatians", 6], ["Ephesians", 6],
    ["Philippians", 4], ["Colossians", 4], ["1 Thessalonians", 5], ["2 Thessalonians", 3], ["1 Timothy", 6],
    ["2 Timothy", 4], ["Titus", 3], ["Philemon", 1], ["Hebrews", 13], ["James", 5], ["1 Peter", 5], ["2 Peter", 3],
    ["1 John", 5], ["2 John", 1], ["3 John", 1], ["Jude", 1], ["Revelation", 22],
  ];
  const NAMES = BOOKS.map((b) => b[0]);
  const ONE_CHAPTER = new Set(["Obadiah", "Philemon", "2 John", "3 John", "Jude"]);

  // Abbreviations (lowercase, no spaces or dots). Safe in free text only when followed by chapter:verse.
  const ALIAS = {
    gen: 1, ge: 1, gn: 1, ex: 2, exo: 2, exod: 2, lev: 3, lv: 3, num: 4, nm: 4, nu: 4, deut: 5, dt: 5, deu: 5,
    josh: 6, jos: 6, judg: 7, jdg: 7, jg: 7, ru: 8, rth: 8, "1sam": 9, "1sm": 9, "1sa": 9, "2sam": 10, "2sm": 10,
    "2sa": 10, "1kgs": 11, "1ki": 11, "1kg": 11, "2kgs": 12, "2ki": 12, "2kg": 12, "1chr": 13, "1ch": 13,
    "1chron": 13, "2chr": 14, "2ch": 14, "2chron": 14, ezr: 15, neh: 16, ne: 16, est: 17, esth: 17, jb: 18,
    ps: 19, psa: 19, psalm: 19, pss: 19, psm: 19, prov: 20, pr: 20, prv: 20, pro: 20, eccl: 21, ecc: 21,
    eccles: 21, qoh: 21, song: 22, sos: 22, songofsongs: 22, songs: 22, canticles: 22, isa: 23, jer: 24,
    je: 24, lam: 25, la: 25, ezek: 26, eze: 26, ezk: 26, dan: 27, dn: 27, da: 27, hos: 28, ho: 28, joe: 29,
    jl: 29, am: 30, amo: 30, obad: 31, ob: 31, oba: 31, jon: 32, jnh: 32, mic: 33, mi: 33, nah: 34, na: 34,
    is: 23, hab: 35, zeph: 36, zep: 36, hag: 37, hg: 37, zech: 38, zec: 38, mal: 39, ml: 39, mt: 40, matt: 40, mat: 40,
    mk: 41, mrk: 41, mar: 41, lk: 42, luk: 42, lu: 42, mr: 41, jn: 43, jhn: 43, joh: 43, ac: 44, act: 44, rom: 45, ro: 45,
    rm: 45, "1cor": 46, "1co": 46, "2cor": 47, "2co": 47, gal: 48, ga: 48, eph: 49, ephes: 49, phil: 50,
    php: 50, pp: 50, col: 51, "1thess": 52, "1th": 52, "1thes": 52, "2thess": 53, "2th": 53, "2thes": 53,
    "1tim": 54, "1ti": 54, "2tim": 55, "2ti": 55, tit: 56, ti: 56, philem: 57, phm: 57, phlm: 57, heb: 58,
    jas: 59, jm: 59, jam: 59, "1pet": 60, "1pe": 60, "1pt": 60, "2pet": 61, "2pe": 61, "2pt": 61, "1jn": 62,
    "1jo": 62, "1jhn": 62, "2jn": 63, "2jo": 63, "3jn": 64, "3jo": 64, jud: 65, jd: 65, rev: 66, re: 66,
    revelations: 66, rv: 66,
  };
  // Abbreviations clear enough to count with a chapter alone ("Ps 23", "Rom 8").
  const CHAPTER_OK = new Set(["mt", "ex", "exo", "gen", "phlm", "phm", "ps", "psa", "pss", "gen", "exod", "lev", "deut", "josh", "judg", "neh", "esth", "prov",
    "eccl", "isa", "jer", "lam", "ezek", "dan", "hos", "obad", "mic", "hab", "zeph", "zech", "mal", "matt", "mk", "lk",
    "jn", "rom", "gal", "eph", "phil", "col", "heb", "jas", "rev", "1sam", "2sam", "1kgs", "2kgs", "1chr", "2chr",
    "1cor", "2cor", "1thess", "2thess", "1tim", "2tim", "1pet", "2pet", "1jn", "2jn", "3jn"]);
  // Written in lowercase, an abbreviation counts only if it can't be an ordinary word ("is 3:30", "am 7:00").
  const LOWER_STOP = new Set(["act", "mar", "pro", "jam", "tit", "dan", "joe", "jon", "gal", "col", "hag", "mic", "lam",
    "num", "song", "songs", "jud", "est", "eze", "neh"]);
  const LOWER_OK = new Set(["mt", "mk", "lk", "jn", "ps"]);
  const lowerOk = (k) => FULL[k] || LOWER_OK.has(k) || (k.replace(/^\d/, "").length >= 3 && !LOWER_STOP.has(k)) || /^\d/.test(k);
  // Full names (and "Psalm") are safe in free text even without a verse.
  const FULL = {};
  NAMES.forEach((n, i) => { FULL[key(n)] = i + 1; });
  FULL.psalm = 19; FULL.songofsongs = 22;

  function key(s) {
    return String(s).toLowerCase()
      .replace(/^(first|1st|i)\s+(?=[a-z])/, "1").replace(/^(second|2nd|ii)\s+(?=[a-z])/, "2")
      .replace(/^(third|3rd|iii)\s+(?=[a-z])/, "3").replace(/[\s.]+/g, "");
  }
  function near(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, d = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++d > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++;
      else if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; } else { i++; j++; }
    }
    return d + (a.length - i) + (b.length - j) <= 1;
  }
  // Book number from what a person typed in a search box (forgiving).
  function bookFromQuery(raw) {
    const k = key(raw);
    if (!k) return 0;
    if (FULL[k]) return FULL[k];
    if (ALIAS[k]) return ALIAS[k];
    const keys = NAMES.map(key);
    let i = k.replace(/^\d/, "").length >= 3 ? keys.findIndex((t) => t.startsWith(k)) : -1;
    if (i < 0 && k.length >= 4) i = keys.findIndex((t) => near(k, t) || near(k, t.replace(/s$/, "")));
    return i + 1;
  }
  const chapters = (b) => BOOKS[b - 1][1];
  const name = (b) => NAMES[b - 1];
  function valid(r) {
    if (!r.book || r.ch < 1 || r.ch > chapters(r.book)) return false;
    if (r.vs != null && (r.vs < 1 || r.vs > 200)) return false;
    if (r.ve != null && (r.ve < (r.vs || 0) || r.ve > 200)) return false;
    return true;
  }

  // Search query -> { book, ch, ch2, vs, ve } or null.
  function parse(q) {
    const s = String(q || "").trim();
    const m = s.match(/^((?:[123]|first|second|third|1st|2nd|3rd|i{1,3})?\s*[a-z][a-z.\s]*?)\.?\s*(\d{1,3})(?:\s*([:.])\s*(\d{1,3})(?:\s*[-\u2013]\s*(\d{1,3}))?|\s*[-\u2013]\s*(\d{1,3}))?\s*$/i);
    if (!m) {
      const k = key(s);
      const b = FULL[k] || (ALIAS[k] && (/^\d/.test(k) || (k.length >= 3 && !LOWER_STOP.has(k))) ? ALIAS[k] : 0);
      return b && !/\d/.test(s.replace(/^[123]/, "")) ? { book: b, ch: null } : null;
    }
    const book = bookFromQuery(m[1]);
    if (!book) return null;
    let r;
    if (m[4]) r = { book, ch: +m[2], vs: +m[4], ve: m[5] ? +m[5] : null };
    else if (m[6]) r = { book, ch: +m[2], ch2: +m[6] };
    else if (ONE_CHAPTER.has(name(book))) r = { book, ch: 1, vs: +m[2], ve: null };
    else r = { book, ch: +m[2] };
    if (r.ch2 && (r.ch2 < r.ch || r.ch2 > chapters(book))) return null;
    return valid(r) ? r : null;
  }

  // Every reference in a block of text -> [{ book, ch, vs, ve }] (vs null = whole chapter).
  const BOOK_RX = "((?:[123]|I{1,3}|First|Second|Third|1st|2nd|3rd)\\s*)?([A-Za-z][a-z]+(?:\\s+of\\s+(?:Solomon|Songs))?)\\.?";
  const RX = new RegExp("\\b" + BOOK_RX + "\\s*(\\d{1,3})((?:\\s*[:.]\\s*\\d{1,3}(?:\\s*[-\\u2013\\u2014]\\s*\\d{1,3}(?:\\s*[:.]\\s*\\d{1,3})?)?(?:\\s*,\\s*\\d{1,3}(?:\\s*[-\\u2013\\u2014]\\s*\\d{1,3})?(?![:.]\\d)(?!\\s*[A-Z])(?!\\s+(?!and\\b|or\\b|ff\\b)[a-z]))*)?(?:\\s*[-\\u2013\\u2014]\\s*\\d{1,3}(?![:.]\\d))?(?:\\s*;\\s*\\d{1,3}(?!\\s*[A-Z])(?:\\s*[:.]\\s*\\d{1,3}(?:\\s*[-\\u2013]\\s*\\d{1,3})?(?:\\s*,\\s*\\d{1,3}(?:\\s*[-\\u2013]\\s*\\d{1,3})?(?![:.]\\d)(?!\\s*[A-Z]))*)?)*)", "g");
  // Like text.replace(RX, fn), except that when fn returns null (not a reference) the scan
  // resumes right after the first word, so "and 1 Cor 13:4" still finds "1 Cor 13:4".
  function scan(text, fn) {
    const str = String(text || "");
    let out = "", last = 0, m;
    const rx = new RegExp(RX.source, "g"); // own copy: fn may call extract() (nested scan)
    while ((m = rx.exec(str))) {
      const r = fn(...m);
      if (r == null) { rx.lastIndex = m.index + Math.max(1, (m[0].match(/^\S+/) || [""])[0].length); continue; }
      out += str.slice(last, m.index) + r;
      last = m.index + m[0].length;
    }
    return out + str.slice(last);
  }
  function extract(text) {
    const out = [];
    const seen = new Set();
    const add = (r) => {
      if (!valid(r)) return;
      const id = [r.book, r.ch, r.vs, r.ve].join(".");
      if (!seen.has(id)) { seen.add(id); out.push(r); }
    };
    scan(text, (all, num, word, ch, rest) => {
      const k = key((num || "") + word);
      const book = FULL[k] || ALIAS[k];
      if (!book) return null;
      const hasVerse = /^\s*[:.]\s*\d/.test(rest);
      if (!FULL[k] && !hasVerse && !CHAPTER_OK.has(k)) return null; // most abbreviations need chapter:verse
      if (/^[a-z]/.test(word) && (!hasVerse || !lowerOk(k))) return null; // lowercase: chapter:verse and not a common word
      if (!hasVerse && /^\s*\.\s*\d/.test(rest)) return null;
      // Split "8:28, 31; 9:1-4" into pieces, carrying the chapter forward.
      const pieces = (ch + rest).split(/\s*;\s*/);
      pieces.forEach((p) => {
        const cm = p.match(/^(\d{1,3})(?:\s*[:.]\s*(.+)|\s*[-\u2013\u2014]\s*(\d{1,3}))?\s*$/);
        if (!cm) return;
        const c = +cm[1];
        if (ONE_CHAPTER.has(name(book)) && !cm[2] && !cm[3]) return add({ book, ch: 1, vs: c, ve: null });
        if (cm[3] && ONE_CHAPTER.has(name(book))) return add({ book, ch: 1, vs: c, ve: +cm[3] });
        if (cm[3]) { for (let x = c; x <= +cm[3] && x <= chapters(book); x++) add({ book, ch: x, vs: null, ve: null }); return; }
        if (!cm[2]) return add({ book, ch: c, vs: null, ve: null });
        // Across chapters ("10:16-11:1"): the rest of the first chapter, whole chapters between, the start of the last.
        const xm = cm[2].match(/^(\d{1,3})\s*[-\u2013\u2014]\s*(\d{1,3})\s*[:.]\s*(\d{1,3})/);
        if (xm && +xm[2] > c) {
          add({ book, ch: c, vs: +xm[1], ve: 200 });
          for (let x = c + 1; x < +xm[2] && x <= chapters(book); x++) add({ book, ch: x, vs: null, ve: null });
          if (+xm[2] <= chapters(book)) add({ book, ch: +xm[2], vs: 1, ve: +xm[3] > 1 ? +xm[3] : null });
          return;
        }
        cm[2].split(/\s*,\s*/).forEach((v) => {
          const vm = v.match(/^(\d{1,3})(?:\s*[-\u2013\u2014]\s*(\d{1,3}))?/);
          if (vm) add({ book, ch: c, vs: +vm[1], ve: vm[2] ? +vm[2] : null });
        });
      });
      return all;
    });
    return out;
  }

  // Like extract(), plus bare "8:3" / "8:3-5" references, which are taken to be in defaultBook
  // (the book of the note's main passage). Times of day ("10:30 am") are skipped.
  function extractIn(text, defaultBook) {
    const out = extract(text);
    if (!defaultBook) return out;
    const masked = scan(text, (all) => (extract(all).length ? " ".repeat(all.length) : null));
    const seen = new Set(out.map((r) => [r.book, r.ch, r.vs, r.ve].join(".")));
    const rx = /(^|[^\w:.])(\d{1,3}):(\d{1,3})(?:\s*[-\u2013\u2014]\s*(\d{1,3}))?(?!\d|:\d)(?!\s*(?:[ap]\.?m\b))/gi;
    let m;
    while ((m = rx.exec(masked))) {
      const r = { book: defaultBook, ch: +m[2], vs: +m[3], ve: m[4] && +m[4] > +m[3] ? +m[4] : null };
      const id = [r.book, r.ch, r.vs, r.ve].join(".");
      if (valid(r) && !seen.has(id)) { seen.add(id); out.push(r); }
    }
    return out;
  }

  // Wrap each reference in text: fn(matchedText, firstRef) returns the replacement.
  function linkify(text, fn) {
    return scan(text, (all, num, word, ch, rest) => {
      const k = key((num || "") + word);
      const book = FULL[k] || ALIAS[k];
      if (!book) return null;
      const hasVerse = /^\s*[:.]\s*\d/.test(rest);
      if (!FULL[k] && !hasVerse && !CHAPTER_OK.has(k)) return null;
      if (/^[a-z]/.test(word) && (!hasVerse || !lowerOk(k))) return null;
      const first = extract(all)[0];
      return first ? fn(all, first) : null;
    });
  }

  function format(r) {
    if (!r) return "";
    let s = name(r.book) + (r.ch ? " " + r.ch : "");
    if (r.ch2) s += "-" + r.ch2;
    if (r.vs != null) s += ":" + r.vs + (r.ve >= 200 ? "ff" : r.ve ? "-" + r.ve : "");
    return s;
  }

  const api = { BOOKS, NAMES, parse, extract, extractIn, linkify, format, name, chapters, bookFromQuery };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Refs = api;
})(typeof window !== "undefined" ? window : globalThis);
