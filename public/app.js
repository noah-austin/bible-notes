// Bible Notes front end: a small hash-routed single page app.
(function () {
  const $app = document.getElementById("app");
  let META = null;

  // ---- helpers ----
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== "" && v != null).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
  const date = (d) => new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const gateway = (label) => "https://www.biblegateway.com/passage/?search=" + encodeURIComponent(label) + "&version=ESV";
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
        ${first ? `<a class="btn" href="#/read/${first.book}/${first.ch}">Chapter notes</a><a class="btn" target="_blank" rel="noopener" href="${gateway(refLabel(first))}">Read (ESV)</a>` : ""}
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

  async function viewChapter(book, ch) {
    setNav("books");
    const d = await api(`/chapter/${book}/${ch}`);
    const label = `${d.name} ${ch}`;
    const prev = ch > 1 ? `#/read/${book}/${ch - 1}` : book > 1 ? `#/read/${book - 1}/${Refs.chapters(book - 1)}` : "";
    const next = ch < d.chapters ? `#/read/${book}/${ch + 1}` : book < 66 ? `#/read/${book + 1}/1` : "";
    let html = "", group = undefined;
    for (const n of d.notes) {
      const g = n.first_verse == null ? "Whole chapter" : "From verse " + n.first_verse;
      if (g !== group) { html += `<div class="verse-group">${esc(g)}</div>`; group = g; }
      html += card(n, "");
    }
    $app.innerHTML = `
      <div class="row" style="justify-content:space-between"><h1>${esc(label)}</h1>
        <div class="row"><a class="btn" target="_blank" rel="noopener" href="${gateway(label)}">Read (ESV)</a><a class="btn primary" href="#/new?${qs({ passage: label })}">Add note</a></div></div>
      <div class="pager">${prev ? `<a class="btn" href="${prev}">Previous</a>` : "<span></span>"}<a class="btn" href="#/book/${book}">${esc(d.name)}</a>${next ? `<a class="btn" href="${next}">Next</a>` : "<span></span>"}</div>
      ${html || `<div class="empty">No notes on ${esc(label)} yet.</div>`}`;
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
      if (parts[0] === "read") return await viewChapter(+parts[1], +parts[2]);
      $app.innerHTML = `<div class="empty">Page not found. <a href="#/">Home</a></div>`;
    } catch (e) {
      if (e.message !== "signed out") $app.innerHTML = `<div class="empty">${esc(e.message)}. <a href="#/">Home</a></div>`;
    }
  }

  window.addEventListener("hashchange", route);
  fetch("/api/me", { credentials: "same-origin" }).then((r) => r.json()).then((me) => (me.signedIn ? route() : showLogin()))
    .catch(() => { $app.innerHTML = '<div class="empty">Cannot reach the server.</div>'; });
})();
