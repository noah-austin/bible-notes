// Bible Notes front end: a small hash-routed single page app.
(function () {
  const $app = document.getElementById("app");
  let META = null;

  // ---- helpers ----
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== "" && v != null).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
  const date = (d) => new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const gateway = (label) => "https://www.biblegateway.com/passage/?search=" + encodeURIComponent(label) + "&version=NASB1995";
  const refLabel = (r) => Refs.format({ book: r.book, ch: r.ch, vs: r.vs, ve: r.ve });

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  async function api(path, opts = {}) {
    const res = await fetch("/api" + path, {
      method: opts.method || "GET",
      headers: opts.body ? { "Content-Type": "application/json" } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
    });
    if (res.status === 401 && path !== "/login") { showLogin(); throw new Error("signed out"); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  // Light formatting: paragraphs, "- " bullets, "# " headings, "> " quotes, **bold**, *italic*, linked references.
  function render(text) {
    const inline = (s) => Refs.linkify(esc(s), (all, r) => `<a class="ref" href="#/search?${qs({ q: Refs.format(r) })}">${all}</a>`)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>");
    const out = [];
    let list = null, para = [];
    const flush = () => {
      if (para.length) out.push("<p>" + para.map(inline).join("<br>") + "</p>");
      para = [];
      if (list) { out.push("<ul>" + list.map((l) => "<li>" + inline(l) + "</li>").join("") + "</ul>"); list = null; }
    };
    String(text || "").split(/\r?\n/).forEach((line) => {
      const t = line.trim();
      if (!t) return flush();
      let m;
      if ((m = t.match(/^[-*]\s+(.*)/))) { if (para.length) { const l = list; list = null; flush(); list = l; } (list = list || []).push(m[1]); return; }
      if (list) flush();
      if ((m = t.match(/^#{1,3}\s+(.*)/))) { flush(); out.push("<h3>" + inline(m[1]) + "</h3>"); return; }
      if ((m = t.match(/^>\s?(.*)/))) { flush(); out.push("<blockquote>" + inline(m[1]) + "</blockquote>"); return; }
      para.push(t);
    });
    flush();
    return out.join("");
  }

  function snippet(n, q) {
    const text = String(n.body || "").split(/\r?\n/).map((l) => l.trim().replace(/^(#{1,3}|[-*]|>)\s+/, ""))
      .join(" ").replace(/\*\*?/g, "").replace(/\s+/g, " ").trim();
    let i = 0;
    const words = String(q || "").toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    for (const w of words) { const j = text.toLowerCase().indexOf(w); if (j >= 0) { i = Math.max(0, j - 60); break; } }
    let s = esc(text.slice(i, i + 200)) + (text.length > i + 200 ? "..." : "");
    if (i > 0) s = "..." + s;
    words.forEach((w) => { s = s.replace(new RegExp("(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"), "<mark>$1</mark>"); });
    return s;
  }

  function card(n, q) {
    const main = (n.refs || []).filter((r) => r.main).map(refLabel);
    const title = n.title || main[0] || "(untitled)";
    return `<a class="card" href="#/note/${n.id}">
      <div class="card-title">${esc(title)}</div>
      <div class="card-meta">${esc([n.passage && n.passage !== title ? n.passage : "", n.source, date(n.updated_at)].filter(Boolean).join("  |  "))}</div>
      <div class="card-snip">${snippet(n, q)}</div>
    </a>`;
  }

  function setNav(which) {
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === which));
  }

  // ---- views ----
  function showLogin() {
    setNav("");
    $app.innerHTML = `<form class="login card" id="login">
      <h1>Bible Notes</h1>
      <div class="field"><label for="pw">Password</label><input type="password" id="pw" autocomplete="current-password" autofocus></div>
      <div class="err" id="err"></div>
      <button class="btn primary" type="submit">Sign in</button>
    </form>`;
    document.getElementById("login").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api("/login", { method: "POST", body: { password: document.getElementById("pw").value } });
        META = null;
        route();
      } catch (err) { document.getElementById("err").textContent = err.message; }
    };
  }

  async function meta() {
    if (!META) META = await api("/meta");
    return META;
  }

  async function viewSearch(params) {
    setNav("");
    const m = await meta();
    const q = params.get("q") || "", source = params.get("source") || "", tag = params.get("tag") || "";
    const link = (o) => "#/search?" + qs({ q, source, tag, ...o });
    $app.innerHTML = `
      <form class="search" id="sf"><input type="search" id="q" placeholder="Search a verse (Rom 8:28) or a word" value="${esc(q)}" autocomplete="off" enterkeyhint="search"><button class="btn primary">Search</button></form>
      <div class="chips">${m.sources.map((s) => `<a class="chip ${s === source ? "on" : ""}" href="${link({ source: s === source ? "" : s })}">${esc(s)}</a>`).join("")}</div>
      ${m.tags.length ? `<div class="chips">${m.tags.slice(0, 16).map((t) => `<a class="chip ${t.tag === tag ? "on" : ""}" href="${link({ tag: t.tag === tag ? "" : t.tag })}">#${esc(t.tag)}</a>`).join("")}</div>` : ""}
      <div id="results"><p class="muted">Loading...</p></div>`;
    document.getElementById("sf").onsubmit = (e) => {
      e.preventDefault();
      location.hash = "#/search?" + qs({ q: document.getElementById("q").value.trim(), source, tag });
    };
    const data = await api("/notes?" + qs({ q, source, tag }));
    const $r = document.getElementById("results");
    let head = "";
    if (data.kind === "ref") {
      const r = data.ref;
      const readLink = r.ch ? `<a class="btn" href="#/read/${r.book}/${r.ch}">Open chapter</a>` : `<a class="btn" href="#/book/${r.book}">Open book</a>`;
      head = `<div class="row" style="justify-content:space-between;margin:6px 0 10px">
        <h2 style="margin:0">${esc(data.label)}</h2>
        <div class="row">${readLink}<a class="btn" href="#/new?${qs({ passage: data.label })}">Add note</a></div></div>`;
    } else if (data.kind === "recent") head = `<h2>Recent notes</h2>`;
    else head = `<h2>${data.notes.length} result${data.notes.length === 1 ? "" : "s"}</h2>`;
    $r.innerHTML = head + (data.notes.length ? data.notes.map((n) => card(n, data.kind === "text" ? q : "")).join("")
      : `<div class="empty">${data.kind === "recent" && !source && !tag ? 'No notes yet. Tap <b>New note</b> to write your first one.' : "Nothing found."}</div>`);
  }

  async function viewNote(id) {
    setNav("");
    const n = await api("/notes/" + id);
    const main = n.refs.filter((r) => r.main), other = n.refs.filter((r) => !r.main);
    const first = main[0] || other[0];
    $app.innerHTML = `
      <h1>${esc(n.title || (main[0] ? refLabel(main[0]) : "(untitled)"))}</h1>
      ${n.passage ? `<div class="passage">${esc(n.passage)}</div>` : ""}
      <div class="card-meta">${esc(n.source)}  |  Updated ${esc(date(n.updated_at))}${n.tags.length ? "  |  " + n.tags.map((t) => `<a href="#/search?${qs({ tag: t })}">#${esc(t)}</a>`).join(" ") : ""}</div>
      ${n.refs.length ? `<div class="chips" style="margin-top:10px">${main.concat(other).map((r) => `<a class="chip ${r.main ? "main" : "ref"}" href="#/search?${qs({ q: refLabel(r) })}">${esc(refLabel(r))}</a>`).join("")}</div>` : ""}
      <div class="note-body card">${render(n.body) || '<p class="muted">(no text)</p>'}</div>
      <div class="row">
        <a class="btn primary" href="#/edit/${n.id}">Edit</a>
        ${first ? `<a class="btn" href="#/read/${first.book}/${first.ch}?tab=notes">Chapter notes</a><a class="btn" target="_blank" rel="noopener" href="${gateway(refLabel(first))}">Read (NASB 1995)</a>` : ""}
        <button class="btn danger" id="del">Delete</button>
      </div>
      <p class="muted small">Created ${esc(date(n.created_at))}</p>`;
    document.getElementById("del").onclick = async () => {
      if (!confirm("Delete this note? This cannot be undone.")) return;
      await api("/notes/" + n.id, { method: "DELETE" });
      META = null;
      toast("Note deleted");
      location.hash = "#/";
    };
  }

  async function viewEdit(id, params) {
    setNav(id ? "" : "new");
    const m = await meta();
    const DRAFT = "bn-draft";
    let n = id ? await api("/notes/" + id) : null;
    if (!n) {
      let draft = null;
      try { draft = JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch (e) { /* no storage */ }
      n = draft && !params.get("passage") ? draft : { title: "", passage: params.get("passage") || "", body: "", source: params.get("source") || "Personal study", tags: [] };
    }
    $app.innerHTML = `
      <h1>${id ? "Edit note" : "New note"}</h1>
      <form id="ef">
        <div class="field"><label for="passage">Passage (the verses this note is about)</label>
          <input type="text" id="passage" placeholder="Matthew 8:1-4" value="${esc(n.passage)}" autocomplete="off"></div>
        <div class="field"><label for="title">Title (optional)</label>
          <input type="text" id="title" placeholder="The leper: Jesus touches the untouchable" value="${esc(n.title)}"></div>
        <div class="row field">
          <div style="flex:1;min-width:160px"><label for="source">Source</label>
            <select id="source">${m.sources.map((s) => `<option ${s === n.source ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
          <div style="flex:2;min-width:180px"><label for="tags">Tags (comma separated)</label>
            <input type="text" id="tags" placeholder="faith, healing" value="${esc((n.tags || []).join(", "))}" list="taglist" autocomplete="off">
            <datalist id="taglist">${m.tags.map((t) => `<option value="${esc(t.tag)}">`).join("")}</datalist></div>
        </div>
        <div class="field"><label for="body">Notes</label>
          <textarea id="body" placeholder="Write freely. Any reference you type (Rom 8:28, John 3, Ps 23) is filed under that verse automatically.">${esc(n.body)}</textarea>
          <div class="detected" id="detected"></div></div>
        <div class="row">
          <button class="btn primary" type="submit">Save</button>
          <a class="btn" href="${id ? "#/note/" + id : "#/"}" id="cancel">Cancel</a>
          <span class="muted small">Formatting: "- " bullet, "# " heading, "> " quote, **bold**</span>
        </div>
      </form>`;
    const $ = (s) => document.getElementById(s);
    const values = () => ({ passage: $("passage").value, title: $("title").value, source: $("source").value, tags: $("tags").value, body: $("body").value });
    const detect = () => {
      const v = values();
      const main = Refs.extract(v.passage).map(Refs.format);
      const other = Refs.extract(v.title + "\n" + v.body).map(Refs.format).filter((x) => !main.includes(x));
      $("detected").textContent = main.length || other.length
        ? "Filed under: " + main.concat(other).slice(0, 25).join(", ") + (main.length + other.length > 25 ? " ..." : "")
        : "No references detected yet.";
      if (!id) { try { localStorage.setItem(DRAFT, JSON.stringify({ ...v, tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean) })); } catch (e) { /* no storage */ } }
    };
    ["passage", "title", "body", "tags", "source"].forEach((k) => $(k).addEventListener("input", detect));
    detect();
    if (!id && !n.passage) $("passage").focus();
    const save = async (e) => {
      if (e) e.preventDefault();
      const v = values();
      if (!v.body.trim() && !v.title.trim()) return toast("Write something first");
      const saved = id ? await api("/notes/" + id, { method: "PUT", body: v }) : await api("/notes", { method: "POST", body: v });
      try { if (!id) localStorage.removeItem(DRAFT); } catch (err) { /* no storage */ }
      META = null;
      toast("Saved");
      location.hash = "#/note/" + saved.id;
    };
    $("ef").onsubmit = save;
    $("cancel").onclick = () => { try { if (!id) localStorage.removeItem(DRAFT); } catch (e) { /* no storage */ } };
    $("body").addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "s") save(e); });
  }

  async function viewBooks() {
    setNav("books");
    const m = await meta();
    const tile = (b, i) => {
      const c = m.counts[i + 1] || 0;
      return `<a class="tile ${c ? "has" : ""}" href="#/book/${i + 1}"><span>${esc(b[0])}</span>${c ? `<span class="n">${c}</span>` : ""}</a>`;
    };
    $app.innerHTML = `<h1>Books</h1>
      <div class="testament">Old Testament</div><div class="grid">${m.books.slice(0, 39).map(tile).join("")}</div>
      <div class="testament">New Testament</div><div class="grid">${m.books.slice(39).map((b, i) => tile(b, i + 39)).join("")}</div>`;
  }

  async function viewBook(book) {
    setNav("books");
    const d = await api("/book/" + book);
    let tiles = "";
    for (let c = 1; c <= d.chapters; c++) {
      const n = d.counts[c] || 0;
      tiles += `<a class="tile ${n ? "has" : ""}" href="#/read/${book}/${c}"><span>${c}</span>${n ? `<span class="n">${n}</span>` : ""}</a>`;
    }
    $app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>${esc(d.name)}</h1><a class="btn" href="#/search?${qs({ q: d.name })}">All notes</a></div>
      <div class="grid ch">${tiles}</div>`;
  }

  // Grammar code expansion -> short readable parsing: "Verb, aorist, active, imperative, 2nd person, plural".
  function parsing(text) {
    if (!text) return "";
    return text.replace(/\([^)]*\)/g, "").split(/\s*;\s*/).map((p) => p.split("=")[1] || "").map((x) => x.trim())
      .filter((x) => x && !/^(Common|Absolute|Normal)$/i.test(x))
      .map((x, i) => (i === 0 ? x : x.toLowerCase())).map((x) => x.replace(/^(\d)(st|nd|rd|th)?$/, "$1$2 person").replace(/^(first|second|third)$/, "$1 person"))
      .join(", ");
  }
  const heb = (w) => String(w || "").replace(/\//g, "");
  // Glosses mark Hebrew prefixes with "/" ("in/ beginning") and the object marker as "<obj.>".
  const gloss = (g) => String(g || "").replace(/<\.?obj\.?>/g, "[obj]").replace(/\s*\/\s*/g, " ").replace(/\s+/g, " ").trim();
  let CH = null; // the chapter's language data while the study view is open

  async function viewChapter(book, ch, params) {
    setNav("books");
    const tab = params.get("tab") || "study";
    const focus = +params.get("v") || 0;
    const [d, lang, counts] = await Promise.all([
      api(`/chapter/${book}/${ch}`),
      tab === "study" ? api(`/lang/${book}/${ch}`) : null,
      tab === "study" ? api(`/verse-counts/${book}/${ch}`) : null,
    ]);
    const label = `${d.name} ${ch}`;
    const prev = ch > 1 ? `#/read/${book}/${ch - 1}?tab=${tab}` : book > 1 ? `#/read/${book - 1}/${Refs.chapters(book - 1)}?tab=${tab}` : "";
    const next = ch < d.chapters ? `#/read/${book}/${ch + 1}?tab=${tab}` : book < 66 ? `#/read/${book + 1}/1?tab=${tab}` : "";
    let body = "";
    if (tab === "notes") {
      let group;
      for (const n of d.notes) {
        const g = n.first_verse == null ? "Whole chapter" : "From verse " + n.first_verse;
        if (g !== group) { body += `<div class="verse-group">${esc(g)}</div>`; group = g; }
        body += card(n, "");
      }
      body = body || `<div class="empty">No notes on ${esc(label)} yet.</div>`;
    } else {
      CH = lang;
      const rtl = lang.lang === "hebrew";
      if (counts[0]) body += `<a class="chap-notes" href="#/read/${book}/${ch}?tab=notes">${counts[0]} note${counts[0] === 1 ? "" : "s"} on the whole chapter</a>`;
      body += lang.verses.map((vv) => {
        const n = counts[vv.v] || 0;
        const words = vv.words.map((w, i) => `<button class="wd" data-v="${vv.v}" data-i="${i}"><span class="og ${rtl ? "he" : "gr"}">${esc(rtl ? heb(w.w) : w.w)}</span><span class="gl">${esc(gloss(w.gloss))}</span></button>`).join("");
        return `<div class="verse ${vv.v === focus ? "focus" : ""}" id="v${vv.v}">
          <button class="vnum" data-v="${vv.v}">${vv.v === 0 ? "Title" : vv.v}${n ? `<span class="vn">${n}</span>` : ""}</button>
          <div class="words ${rtl ? "rtl" : ""}" ${rtl ? 'dir="rtl"' : ""}>${words}</div></div>`;
      }).join("");
      body += `<p class="muted small attr">${rtl ? "Hebrew: Leningrad Codex" : "Greek: NA27/28 text"}, word by word with English glosses. Data from STEPBible.org (Tyndale House, Cambridge), CC BY 4.0. Tap a word for its meaning; tap a verse number for notes.</p>`;
    }
    $app.innerHTML = `
      <div class="row" style="justify-content:space-between"><h1>${esc(label)}</h1>
        <div class="row"><a class="btn" target="_blank" rel="noopener" href="${gateway(label)}">Read (NASB 1995)</a><a class="btn primary" href="#/new?${qs({ passage: label })}">Add note</a></div></div>
      <div class="tabs"><a class="tab ${tab === "study" ? "on" : ""}" href="#/read/${book}/${ch}">${book <= 39 ? "Hebrew" : "Greek"} study</a><a class="tab ${tab === "notes" ? "on" : ""}" href="#/read/${book}/${ch}?tab=notes">Notes (${d.notes.length})</a></div>
      <div class="pager">${prev ? `<a class="btn" href="${prev}">Previous</a>` : "<span></span>"}<a class="btn" href="#/book/${book}">${esc(d.name)}</a>${next ? `<a class="btn" href="${next}">Next</a>` : "<span></span>"}</div>
      ${body}
      <div class="sheet" id="sheet" hidden></div>`;
    if (tab !== "study") return;
    if (focus) { const el = document.getElementById("v" + focus); if (el) setTimeout(() => el.scrollIntoView({ block: "center" }), 50); }
    $app.querySelectorAll(".wd").forEach((b) => (b.onclick = () => openWord(book, ch, +b.dataset.v, +b.dataset.i)));
    $app.querySelectorAll(".vnum").forEach((b) => (b.onclick = () => openVerse(book, ch, +b.dataset.v, d.name)));
  }

  function sheet(html) {
    const $s = document.getElementById("sheet");
    $s.innerHTML = `<div class="sheet-card"><button class="sheet-x" aria-label="Close">Close</button>${html}</div>`;
    $s.hidden = false;
    $s.onclick = (e) => { if (e.target === $s || e.target.classList.contains("sheet-x")) $s.hidden = true; };
    return $s;
  }

  async function openWord(book, ch, v, i) {
    const w = CH.verses.find((x) => x.v === v).words[i];
    const rtl = CH.lang === "hebrew";
    const brief = CH.lex[w.strong] || {};
    const $s = sheet(`<div class="lex-head"><span class="og big ${rtl ? "he" : "gr"}">${esc(rtl ? heb(w.w) : w.w)}</span> <span class="muted">${esc(w.tr)}</span></div>
      <p><b>${esc(gloss(w.gloss))}</b> in ${esc(Refs.name(book))} ${ch}:${v === 0 ? "title" : v}</p>
      <p class="small"><b>Form:</b> ${esc(parsing(CH.morph[w.code]) || w.code || "")}</p>
      <p class="small"><b>Dictionary form:</b> <span class="${rtl ? "he" : "gr"}">${esc(brief.lemma || w.lemma)}</span> ${esc(brief.translit || "")}, "${esc(brief.gloss || "")}" (${esc(w.strong)})</p>
      <div id="lexdef" class="lexdef muted small">Loading definition...</div>`);
    if (!w.strong) return;
    try {
      const e = await api("/word/" + w.strong);
      $s.querySelector("#lexdef").outerHTML = `<div class="lexdef">${lexHtml(e.definition)}</div>
        <a class="btn" href="#/word/${e.strong}">Used in ${e.uses} verse${e.uses === 1 ? "" : "s"}: see all</a>`;
    } catch (err) { $s.querySelector("#lexdef").textContent = "No definition available."; }
  }

  // Lexicon text keeps only <b> and <i>; everything else is escaped.
  function lexHtml(t) {
    return esc(t || "").replace(/&lt;(\/?)(b|i)&gt;/g, "<$1$2>").split(/\n+/).map((p) => `<p>${p}</p>`).join("");
  }

  async function openVerse(book, ch, v, name) {
    const label = v === 0 ? `${name} ${ch}` : `${name} ${ch}:${v}`;
    const $s = sheet(`<h2 style="margin-top:0">${esc(label)}</h2><div id="vnotes" class="muted small">Loading...</div>
      <div class="row" style="margin-top:10px"><a class="btn primary" href="#/new?${qs({ passage: label })}">Add note on ${esc(label)}</a>
      <a class="btn" target="_blank" rel="noopener" href="${gateway(label)}">Read (NASB 1995)</a></div>`);
    const data = await api("/notes?" + qs({ q: label }));
    $s.querySelector("#vnotes").outerHTML = data.notes.length ? `<div>${data.notes.map((n) => card(n, "")).join("")}</div>` : `<p class="muted">No notes on this verse yet.</p>`;
  }

  async function viewWord(strong) {
    setNav("");
    const e = await api("/word/" + strong);
    const rtl = strong[0] === "H";
    let html = "", lastBook = 0;
    for (const [b, c, v] of e.refs) {
      if (b !== lastBook) { html += `${lastBook ? "</div>" : ""}<div class="verse-group">${esc(Refs.name(b))}</div><div class="chips">`; lastBook = b; }
      html += `<a class="chip ref" href="#/read/${b}/${c}?v=${v}">${c}:${v}</a>`;
    }
    if (lastBook) html += "</div>";
    $app.innerHTML = `<div class="lex-head"><span class="og big ${rtl ? "he" : "gr"}">${esc(e.lemma)}</span> <span class="muted">${esc(e.translit)}</span></div>
      <p><b>${esc(e.gloss)}</b> <span class="muted">(${esc(e.strong)}, ${rtl ? "Hebrew" : "Greek"})</span></p>
      <div class="card lexdef">${lexHtml(e.definition)}</div>
      <h2>Used in ${e.uses} verse${e.uses === 1 ? "" : "s"}</h2>${html}
      <p class="muted small attr">Lexicon and word data from STEPBible.org (Tyndale House, Cambridge), CC BY 4.0.</p>`;
  }

  // ---- router ----
  async function route() {
    const h = location.hash.replace(/^#/, "") || "/";
    const [p, query] = h.split("?");
    const params = new URLSearchParams(query || "");
    const parts = p.split("/").filter(Boolean);
    window.scrollTo(0, 0);
    try {
      if (!parts.length || parts[0] === "search") return await viewSearch(params);
      if (parts[0] === "note") return await viewNote(+parts[1]);
      if (parts[0] === "new") return await viewEdit(null, params);
      if (parts[0] === "edit") return await viewEdit(+parts[1], params);
      if (parts[0] === "books") return await viewBooks();
      if (parts[0] === "book") return await viewBook(+parts[1]);
      if (parts[0] === "read") return await viewChapter(+parts[1], +parts[2], params);
      if (parts[0] === "word") return await viewWord(String(parts[1]).toUpperCase());
      $app.innerHTML = `<div class="empty">Page not found. <a href="#/">Home</a></div>`;
    } catch (e) {
      if (e.message !== "signed out") $app.innerHTML = `<div class="empty">${esc(e.message)}. <a href="#/">Home</a></div>`;
    }
  }

  window.addEventListener("hashchange", route);
  fetch("/api/me", { credentials: "same-origin" }).then((r) => r.json()).then((me) => (me.signedIn ? route() : showLogin()))
    .catch(() => { $app.innerHTML = '<div class="empty">Cannot reach the server.</div>'; });
})();
