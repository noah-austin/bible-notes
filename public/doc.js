// Darash documents: shared by the server and the browser.
// A document is Markdown-ish text. "## Heading" starts a section; each section is filed under
// the verses in its heading ("Verses 2-4: Giving", "8:1-4: The leper", "John 11:1-16") and the
// verses quoted in its verse boxes ("> ... Luke 6:40"); other verses it mentions link to it too.
(function (root, factory) {
  const Refs = typeof module === "object" && module.exports ? require("./refs.js") : root.Refs;
  const api = factory(Refs);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Doc = api;
})(typeof self !== "undefined" ? self : this, function (Refs) {
  const slug = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "section";

  // Sections of a body. Section 0 is any text before the first "## " heading.
  function sections(body) {
    const lines = String(body || "").split(/\r?\n/);
    const out = [{ i: 0, heading: "", anchor: "top", line: 0, text: [] }];
    const used = new Set();
    lines.forEach((line, n) => {
      const m = line.match(/^##\s+(.+?)\s*$/);
      if (m && !/^###/.test(line)) {
        let a = slug(m[1]);
        while (used.has(a)) a += "-2";
        used.add(a);
        out.push({ i: out.length, heading: m[1], anchor: a, line: n, text: [] });
      } else out[out.length - 1].text.push(line);
    });
    for (const s of out) s.text = s.text.join("\n");
    return out;
  }

  // The document's own passage gives context: which book "8:3" means, which chapter "Verses 2-4" means.
  function context(passage) {
    const main = Refs.extract(passage || "");
    const books = [...new Set(main.map((r) => r.book))];
    const chs = main.filter((r) => r.ch && !r.ch2).map((r) => r.ch);
    return { main, book: books.length === 1 ? books[0] : main[0] && main[0].book, ch: books.length === 1 && new Set(chs).size === 1 ? chs[0] : null };
  }

  function headingRefs(h, ctx) {
    const out = Refs.extractIn(h, ctx.book);
    let m;
    if (!out.length && ctx.book && ctx.ch && (m = h.match(/^(?:Verses?|vv?\.)\s+(\d+)(?:\s*[-–]\s*(\d+))?/i)))
      out.push({ book: ctx.book, ch: ctx.ch, vs: +m[1], ve: m[2] ? +m[2] : null });
    if (!out.length && ctx.book && (m = h.match(/Chapters?\s+(\d+)(?:\s*[-–]\s*(\d+))?/i)))
      out.push({ book: ctx.book, ch: +m[1], ch2: m[2] ? +m[2] : null });
    return out;
  }

  // Every reference in a document: { sec, anchor, heading, book, ch, ch2, vs, ve, main }.
  // sec -1 is the document as a whole (its passage).
  function file(doc) {
    const ctx = context(doc.passage);
    const out = ctx.main.map((r) => ({ ...r, sec: -1, anchor: "top", heading: "", main: true }));
    const key = (r) => [r.sec, r.book, r.ch, r.ch2 || 0, r.vs || 0, r.ve || 0].join(":");
    const seen = new Set(out.map(key));
    const add = (r, s, main) => {
      const x = { book: r.book, ch: r.ch, ch2: r.ch2 || null, vs: r.vs || null, ve: r.ve || null, sec: s.i, anchor: s.anchor, heading: s.heading, main };
      const k = key(x);
      if (seen.has(k)) { if (main) { const y = out.find((o) => key(o) === k); if (y) y.main = true; } return; }
      seen.add(k); out.push(x);
    };
    for (const s of sections(doc.body)) {
      if (s.heading) for (const r of headingRefs(s.heading, ctx)) add(r, s, true);
      const quoted = s.text.split("\n").filter((l) => /^\s*>/.test(l)).join("\n");
      const hasHeadingRef = s.heading && headingRefs(s.heading, ctx).length;
      for (const r of Refs.extractIn(quoted, ctx.book)) add(r, s, !hasHeadingRef);
      for (const r of Refs.extractIn(s.text, ctx.book)) add(r, s, false);
    }
    return out.filter((r) => r.book && r.ch);
  }

  // Plain text for previews: no Markdown marks.
  function plain(text) {
    return String(text || "").split(/\r?\n/).filter((l) => !/^#{1,3}\s/.test(l))
      .map((l) => l.replace(/^\s*([-*]|>|\d+\.)\s+/, "")).join(" ").replace(/(^|[^\\])\*\*?/g, "$1").replace(/\\([*#>\-\\.)])/g, "$1").replace(/\s+/g, " ").trim();
  }

  return { slug, sections, context, file, plain, headingRefs };
});
