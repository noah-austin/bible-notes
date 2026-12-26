// Darash front end: a small hash-routed single page app.
(function () {
  const $app = document.getElementById("app");
  let META = null;
  let SEQ = 0; // bumped on every navigation; a page load that finishes after you've moved on is dropped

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
    const my = SEQ;
    const res = await fetch("/api" + path, {
      method: opts.method || "GET",
      headers: opts.body ? { "Content-Type": "application/json" } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
    });
    if (res.status === 401 && path !== "/login") { showLogin(); throw new Error("signed out"); }
    const data = await res.json().catch(() => ({}));
    if (!opts.method && my !== SEQ) throw new Error("stale");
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
    if (words.length) s = s.replace(new RegExp("(" + words.map((w) => esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gi"), "<mark>$1</mark>");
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
      <h1>Darash</h1>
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
    } else if (data.kind === "recent") {
      let last = null;
      try { last = JSON.parse(localStorage.getItem("bn-last") || "null"); } catch (e) { /* no storage */ }
      head = (last && !source && !tag ? `<a class="card continue" href="#/read/${last.book}/${last.ch}${last.tab && last.tab !== "read" ? "?tab=" + last.tab : ""}"><div class="card-meta">Continue where you left off</div><div class="card-title">${esc(last.label)}</div></a>` : "")
        + `<h2>Recent notes</h2>`;
    }
    else {
      const kv = data.keyVerses || [], fgN = (data.fieldGuide || []).length, cN = (data.commentary || []).length;
      const parts = [`${data.notes.length} note${data.notes.length === 1 ? "" : "s"}`];
      if (fgN) parts.push(`${fgN} Field Guide page${fgN === 1 ? "" : "s"}`);
      if (kv.length) parts.push(`${kv.length} key verse${kv.length === 1 ? "" : "s"}`);
      if (cN) parts.push(`${cN} commentary entr${cN === 1 ? "y" : "ies"}`);
      head = `<h2 class="topic-head">${esc(q)}</h2><p class="muted small">${parts.join(", ")}</p>`
        + (kv.length ? `<h2 class="kv-head">Key verses</h2><div class="kv">${kv.map((k) => `<a class="kv-row" href="#/read/${k.book}/${k.ch}?v=${k.vs}"><span class="kv-ref">${esc(k.label)}</span>${k.text ? `<span class="kv-text">${esc(k.text)}</span>` : ""}<span class="kv-why">${[k.notes ? `${k.notes} note${k.notes === 1 ? "" : "s"}` : "", k.fg ? `${k.fg} Field Guide` : ""].filter(Boolean).join(", ")}</span></a>`).join("")}</div>` : "")
        + (data.notes.length ? `<h2>Your notes</h2>` : "");
    }
    const comHits = (data.commentary || []).map((c) => {
      const ref = `${Refs.name(c.book)} ${c.chapter}${c.vs ? ":" + c.vs + (c.ve && c.ve !== c.vs ? "-" + c.ve : "") : ""}`;
      const snip = esc(c.snippet || "").replace(/&lt;&lt;/g, "<mark>").replace(/&gt;&gt;/g, "</mark>");
      return `<a class="card" href="#/read/${c.book}/${c.chapter}?tab=commentary&c=${encodeURIComponent(c.slug)}${c.vs ? "&v=" + c.vs : ""}">
        <div class="card-meta com-range">${esc(c.short || c.title)}</div><div class="card-title">${esc(ref)}</div><div class="card-snip">${snip}</div></a>`;
    }).join("");
    const fgHtml = fgList(data.fieldGuide, "From your Field Guide") + (comHits ? `<h2 class="com-head">In your commentaries</h2>${comHits}` : "");
    const foot = data.kind === "recent" && !source && !tag ? `<div class="row foot-links"><a href="/api/export.md">Export notes (Markdown)</a><a href="/api/export.json">Export (JSON backup)</a><button class="linkish" id="signout">Sign out</button></div>` : "";
    $r.innerHTML = head + (data.notes.length ? data.notes.map((n) => card(n, data.kind === "text" ? q : "")).join("")
      : `<div class="empty">${data.kind === "recent" && !source && !tag ? 'No notes yet. Tap <b>New note</b> to write your first one.' : fgHtml ? "No notes yet." : "Nothing found."}</div>`) + fgHtml + foot;
    const so = document.getElementById("signout");
    if (so) so.onclick = async () => { await api("/logout", { method: "POST" }).catch(() => {}); showLogin(); };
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
      <div id="fgrel"></div><p class="muted small">Created ${esc(date(n.created_at))}</p>`;
    api(`/notes/${n.id}/connected`).then((c) => {
      const el = document.getElementById("fgrel");
      if (!el) return;
      let h = "";
      if (c.passageText && c.passageText.text) h += `<div class="card passage-text"><div class="card-meta">${esc(c.passageText.label)} (BSB)</div><p class="verse-text">${esc(c.passageText.text)}</p></div>`;
      if (c.sameVerses.length) h += `<h2>Other notes on these verses</h2>${c.sameVerses.map((x) => noteMini(x, x.on)).join("")}`;
      h += fgList(c.fieldGuide, "Field Guide on these verses");
      if (c.fieldGuideTopic && c.fieldGuideTopic.length) h += fgList(c.fieldGuideTopic, "Field Guide on this topic");
      if (c.sameTags.length) h += `<h2>Same tags</h2>${c.sameTags.map((x) => noteMini(x, (x.shared || []).map((t) => "#" + t).join(" "))).join("")}`;
      el.innerHTML = h ? `<div class="connected">${h}</div>` : "";
    }).catch(() => {});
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
    // Unsaved work is kept on this device (new notes and edits alike) until it is saved or discarded.
    const DRAFT = id ? "bn-draft-" + id : "bn-draft";
    const readDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch (e) { return null; } };
    const dropDraft = () => { try { localStorage.removeItem(DRAFT); } catch (e) { /* no storage */ } };
    const draft = readDraft();
    const hasText = (d) => d && ((d.body || "").trim() || (d.title || "").trim());
    let n = id ? await api("/notes/" + id) : null;
    let banner = "";
    if (id) {
      if (hasText(draft) && (draft.body !== n.body || draft.title !== n.title || draft.passage !== n.passage)) {
        n = { ...n, ...draft };
        banner = `<div class="card warn small">Restored changes you hadn't saved. <button class="linkish" id="discard">Discard them</button></div>`;
      }
    } else if (params.get("passage") && hasText(draft)) {
      n = { title: "", passage: params.get("passage"), body: "", source: params.get("source") || "Personal study", tags: [] };
      banner = `<div class="card warn small">You have an unsaved note${draft.passage ? " on " + esc(draft.passage) : ""}. Typing here replaces it. <button class="linkish" id="opendraft">Open it instead</button></div>`;
    } else {
      n = hasText(draft) ? draft : { title: "", passage: params.get("passage") || "", body: "", source: params.get("source") || "Personal study", tags: [] };
    }
    $app.innerHTML = `
      <h1>${id ? "Edit note" : "New note"}</h1>${banner}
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
          <button class="btn primary" type="submit" id="savebtn">Save</button>
          <a class="btn" href="${id ? "#/note/" + id : "#/"}" id="cancel">Cancel</a>
          <span class="muted small">Formatting: "- " bullet, "# " heading, "> " quote, **bold**</span>
        </div>
      </form>`;
    const $ = (s) => document.getElementById(s);
    const values = () => ({ passage: $("passage").value, title: $("title").value, source: $("source").value, tags: $("tags").value, body: $("body").value });
    let dirty = false;
    const detect = () => {
      const v = values();
      const main = Refs.extract(v.passage).map(Refs.format);
      const other = Refs.extract(v.title + "\n" + v.body).map(Refs.format).filter((x) => !main.includes(x));
      $("detected").textContent = main.length || other.length
        ? "Filed under: " + main.concat(other).slice(0, 25).join(", ") + (main.length + other.length > 25 ? " ..." : "")
        : "No references detected yet.";
      if (dirty) { try { localStorage.setItem(DRAFT, JSON.stringify({ ...v, tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean) })); } catch (e) { /* no storage */ } }
    };
    ["passage", "title", "body", "tags", "source"].forEach((k) => $(k).addEventListener("input", () => { dirty = true; detect(); }));
    detect();
    if ($("discard")) $("discard").onclick = () => { dropDraft(); route(); };
    if ($("opendraft")) $("opendraft").onclick = () => { location.hash = "#/new"; };
    if (!id && !n.passage) $("passage").focus();
    const save = async (e) => {
      if (e) e.preventDefault();
      const v = values();
      if (!v.body.trim() && !v.title.trim()) return toast("Write something first");
      const btn = $("savebtn");
      if (btn.disabled) return;
      btn.disabled = true; btn.textContent = "Saving...";
      // Keep a copy until the server confirms, so a dropped connection or expired sign-in loses nothing.
      try { localStorage.setItem(DRAFT, JSON.stringify({ ...v, tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean) })); } catch (err) { /* no storage */ }
      let saved;
      try {
        saved = id ? await api("/notes/" + id, { method: "PUT", body: v }) : await api("/notes", { method: "POST", body: v });
      } catch (err) {
        if (err.message !== "signed out") toast(/fetch|network/i.test(err.message) ? "Not saved: no connection. Your text is kept on this device." : "Not saved: " + err.message);
        if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = "Save"; }
        return;
      }
      dropDraft();
      META = null;
      toast("Saved");
      location.hash = "#/note/" + saved.id;
    };
    $("ef").onsubmit = save;
    $("cancel").onclick = (e) => {
      if (dirty && !confirm("Discard your changes?")) { e.preventDefault(); return; }
      if (dirty) dropDraft();
    };
    $("body").addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "s") save(e); });
  }

  async function viewBooks() {
    setNav("books");
    const m = await meta();
    const tile = (b, i) => {
      const c = m.counts[i + 1] || 0;
      return `<a class="tile ${c ? "has" : ""}" href="#/book/${i + 1}"><span>${esc(b[0])}</span>${c ? `<span class="n">${c}</span>` : ""}</a>`;
    };
    $app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>Books</h1><a class="btn" href="#/library">Commentary library</a></div>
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
    const tab = params.get("tab") || "read";
    const focus = +params.get("v") || 0;
    const [d, lang, counts, fgp, com, rd] = await Promise.all([
      api(`/chapter/${book}/${ch}`),
      tab === "study" ? api(`/lang/${book}/${ch}`) : null,
      tab === "study" ? api(`/verse-counts/${book}/${ch}`) : null,
      api(`/fg/passage/${book}/${ch}`).catch(() => ({ pages: [], counts: {} })),
      tab === "commentary" ? api(`/commentary/${book}/${ch}`) : null,
      tab === "read" ? api(`/read/${book}/${ch}`) : null,
    ]);
    const fgCounts = fgp.counts || {};
    const label = `${d.name} ${ch}`;
    try { localStorage.setItem("bn-last", JSON.stringify({ book, ch, label, tab })); } catch (e) { /* no storage */ }
    const prev = ch > 1 ? `#/read/${book}/${ch - 1}?tab=${tab}` : book > 1 ? `#/read/${book - 1}/${Refs.chapters(book - 1)}?tab=${tab}` : "";
    const next = ch < d.chapters ? `#/read/${book}/${ch + 1}?tab=${tab}` : book < 66 ? `#/read/${book + 1}/1?tab=${tab}` : "";
    let body = "";
    if (tab === "read") {
      body = readBody(rd, focus);
    } else if (tab === "commentary") {
      const list = com.commentaries;
      if (!list.length) body = `<div class="empty">No commentary on ${esc(label)} yet. <a href="#/library">Open the library</a> to import some.</div>`;
      else {
        const pick = params.get("c") || "";
        const shown = pick ? list.filter((c) => c.slug === pick) : list;
        body = `<div class="chips"><a class="chip ${pick ? "" : "on"}" href="#/read/${book}/${ch}?tab=commentary">All</a>${list.map((c) => `<a class="chip ${c.slug === pick ? "on" : ""}" href="#/read/${book}/${ch}?tab=commentary&c=${c.slug}">${esc(c.short || c.title)}</a>`).join("")}</div>`
          + comGroups(shown, { openAll: !!pick || list.length === 1, openFirst: true })
          + `<p class="muted small attr"><a href="#/library">Commentary library</a></p>`;
      }
    } else if (tab === "notes") {
      let group;
      for (const n of d.notes) {
        const g = n.first_verse == null ? "Whole chapter" : "From verse " + n.first_verse;
        if (g !== group) { body += `<div class="verse-group">${esc(g)}</div>`; group = g; }
        body += card(n, "");
      }
      body = (body || `<div class="empty">No notes on ${esc(label)} yet.</div>`) + fgList(fgp.pages);
    } else {
      CH = lang;
      const rtl = lang.lang === "hebrew";
      if (counts[0]) body += `<a class="chap-notes" href="#/read/${book}/${ch}?tab=notes">${counts[0]} note${counts[0] === 1 ? "" : "s"} on the whole chapter</a>`;
      if (fgp.pages.length) body += `<a class="chap-notes fg-link" href="#/read/${book}/${ch}?tab=notes">${fgp.pages.length} Field Guide page${fgp.pages.length === 1 ? "" : "s"} cite this chapter</a>`;
      body += lang.verses.map((vv) => {
        const n = counts[vv.v] || 0, f = fgCounts[vv.v] || 0;
        const words = vv.words.map((w, i) => `<button class="wd" data-v="${vv.v}" data-i="${i}"><span class="og ${rtl ? "he" : "gr"}">${esc(rtl ? heb(w.w) : w.w)}</span><span class="gl">${esc(gloss(w.gloss))}</span></button>`).join("");
        return `<div class="verse ${vv.v === focus ? "focus" : ""}" id="v${vv.v}">
          <button class="vnum" data-v="${vv.v}">${vv.v === 0 ? "Title" : vv.v}${n ? `<span class="vn" title="Your notes">${n}</span>` : ""}${f ? `<span class="vn fg" title="Field Guide pages">${f}</span>` : ""}</button>
          <div class="words ${rtl ? "rtl" : ""}" ${rtl ? 'dir="rtl"' : ""}>${words}</div></div>`;
      }).join("");
      body += `<p class="muted small attr">${rtl ? "Hebrew: Leningrad Codex" : "Greek: NA27/28 text"}, word by word with English glosses. Data from STEPBible.org (Tyndale House, Cambridge), CC BY 4.0. Tap a word for its meaning; tap a verse number for your notes (gold count) and Field Guide pages (teal count).</p>`;
    }
    $app.innerHTML = `
      <div class="row" style="justify-content:space-between"><h1>${esc(label)}</h1>
        <div class="row"><a class="btn" target="_blank" rel="noopener" href="${gateway(label)}">NASB 1995</a><a class="btn primary" href="#/new?${qs({ passage: label })}">Add note</a></div></div>
      <div class="tabs"><a class="tab ${tab === "read" ? "on" : ""}" href="#/read/${book}/${ch}">Read</a><a class="tab ${tab === "study" ? "on" : ""}" href="#/read/${book}/${ch}?tab=study">${book <= 39 ? "Hebrew" : "Greek"}</a><a class="tab ${tab === "commentary" ? "on" : ""}" href="#/read/${book}/${ch}?tab=commentary">Commentary</a><a class="tab ${tab === "notes" ? "on" : ""}" href="#/read/${book}/${ch}?tab=notes">Notes (${d.notes.length + fgp.pages.length})</a></div>
      <div class="pager">${prev ? `<a class="btn" href="${prev}">Previous</a>` : "<span></span>"}<a class="btn" href="#/book/${book}">${esc(d.name)}</a>${next ? `<a class="btn" href="${next}">Next</a>` : "<span></span>"}</div>
      ${body}
      <div class="sheet" id="sheet" hidden></div>`;
    if (tab === "read") bindRead(book, ch, d.name, focus);
    if (tab === "commentary") {
      bindMore($app);
      if (focus) { const el = [...$app.querySelectorAll(".com[open] .com-entry[data-vs]")].find((x) => +x.dataset.vs <= focus && +x.dataset.ve >= focus); if (el) setTimeout(() => el.scrollIntoView({ block: "start" }), 50); }
    }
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
    const $s = sheet(`<h2 style="margin-top:0">${esc(label)}</h2><p class="verse-text" id="vtext"></p>
      <form id="quick" class="quick"><textarea id="quicktext" rows="2" placeholder="Quick note on ${esc(label)}"></textarea>
        <div class="row"><button class="btn primary" id="quicksave">Save note</button><a class="btn" href="#/new?${qs({ passage: label })}">Full editor</a></div></form>
      <div id="vnotes" class="muted small">Loading...</div>

      <div class="row" style="margin-top:10px">
      <a class="btn" target="_blank" rel="noopener" href="${gateway(label)}">Read (NASB 1995)</a></div>`);
    $s.querySelector("#quick").onsubmit = async (e) => {
      e.preventDefault();
      const body = $s.querySelector("#quicktext").value.trim(), b = $s.querySelector("#quicksave");
      if (!body || b.disabled) return;
      b.disabled = true;
      try {
        await api("/notes", { method: "POST", body: { passage: label, title: "", body, source: "Personal study", tags: "" } });
        META = null; toast("Saved"); $s.hidden = true;
        if (document.querySelector(".bv")) return route(); // reading view: redraw with the new note marked
        const vn = document.querySelector(`.vnum[data-v="${v}"]`);
        if (vn) { const c = vn.querySelector(".vn:not(.fg)"); if (c) c.textContent = +c.textContent + 1; else vn.insertAdjacentHTML("beforeend", '<span class="vn" title="Your notes">1</span>'); }
      } catch (err) { b.disabled = false; if (err.message !== "signed out") toast("Not saved: " + err.message); }
    };
    if (v) api(`/text/${book}/${ch}?v=${v}`).then((t) => { const el = $s.querySelector("#vtext"); if (el && t.text) el.innerHTML = esc(t.text) + ` <span class="muted small">${esc(t.translation)}</span>`; }).catch(() => {});
    const [data, fgv, cv] = await Promise.all([
      api("/notes?" + qs({ q: label })),
      api(`/fg/passage/${book}/${ch}${v ? "?v=" + v : ""}`).catch(() => ({ pages: [] })),
      v ? api(`/commentary/${book}/${ch}?v=${v}`).catch(() => ({ commentaries: [] })) : { commentaries: [] },
    ]);
    // In the verse sheet, show only entries on this verse (not chapter introductions).
    const cvAll = cv.commentaries.map((c) => ({ ...c, entries: c.entries.filter((e) => e.vs != null) })).filter((c) => c.entries.length);
    const tsk = cvAll.find((c) => c.slug === "tsk");
    const cvList = cvAll.filter((c) => c.slug !== "tsk");
    $s.querySelector("#vnotes").outerHTML = (data.notes.length ? `<div>${data.notes.map((n) => card(n, "")).join("")}</div>` : `<p class="muted">No notes on this verse yet.</p>`)
      + fgList(fgv.pages)
      + (tsk ? `<h2 class="com-head">Cross-references</h2><div class="xrefs">${tsk.entries.map((e) => xrefHtml(e.body, book)).join("")}</div>` : "")
      + (cvList.length ? `<h2 class="com-head">Commentary</h2>${comGroups(cvList)}` : "");
    bindMore($s);
  }

  async function viewWord(strong) {
    setNav("");
    const e = await api("/word/" + strong);
    const rtl = strong[0] === "H";
    let html = "", lastBook = 0;
    for (const [b, c, v] of e.refs) {
      if (b !== lastBook) { html += `${lastBook ? "</div>" : ""}<div class="verse-group">${esc(Refs.name(b))}</div><div class="chips">`; lastBook = b; }
      html += `<a class="chip ref" href="#/read/${b}/${c}?tab=study&v=${v}">${c}:${v}</a>`;
    }
    if (lastBook) html += "</div>";
    $app.innerHTML = `<div class="lex-head"><span class="og big ${rtl ? "he" : "gr"}">${esc(e.lemma)}</span> <span class="muted">${esc(e.translit)}</span></div>
      <p><b>${esc(e.gloss)}</b> <span class="muted">(${esc(e.strong)}, ${rtl ? "Hebrew" : "Greek"})</span></p>
      <div class="card lexdef">${lexHtml(e.definition)}</div>
      <h2>Used in ${e.uses} verse${e.uses === 1 ? "" : "s"}</h2>${html}
      <p class="muted small attr">Lexicon and word data from STEPBible.org (Tyndale House, Cambridge), CC BY 4.0.</p>`;
  }

  // ---- Reading view: English text with your notes and Field Guide pages marked on the verses ----
  const inlineOn = () => { try { return localStorage.getItem("bn-inline") !== "off"; } catch (e) { return true; } };
  function noteMini(n, on) {
    return `<a class="note-mini" href="#/note/${n.id}"><span class="nm-on">${esc(on)}</span><b>${esc(n.title || n.passage || "Note")}</b>${n.snippet ? `<span class="nm-snip">${esc(n.snippet)}</span>` : ""}</a>`;
  }
  function readBody(rd, focus) {
    const notesById = Object.fromEntries(rd.notes.map((n) => [n.id, n]));
    const byV = rd.byVerse || {}, fgC = rd.fgCounts || {};
    const inline = inlineOn();
    const whole = (byV[0] || []).map((id) => notesById[id]).filter(Boolean);
    const shown = new Set(whole.map((n) => n.id));
    let html = "";
    // Everything on this chapter at a glance
    const nNotes = rd.notes.length, nFg = rd.fieldGuide.length;
    html += `<div class="conn-bar">
      <span>${nNotes ? `<b>${nNotes}</b> note${nNotes === 1 ? "" : "s"}` : "No notes yet"}</span>
      ${nFg ? `<span class="fgc"><b>${nFg}</b> Field Guide page${nFg === 1 ? "" : "s"}</span>` : ""}
      <label class="switch"><input type="checkbox" id="inline" ${inline ? "checked" : ""}> Notes in text</label></div>`;
    if (whole.length) html += `<div class="inline-notes">${whole.map((n) => noteMini(n, "On the whole chapter")).join("")}</div>`;
    if (!rd.items.length) return html + `<div class="empty">English text isn't available for this chapter.</div>`;
    let para = [], pending = [];
    const flush = () => {
      if (para.length) html += `<p class="bp">${para.join(" ")}</p>`;
      if (inline && pending.length) html += `<div class="inline-notes">${pending.join("")}</div>`;
      para = []; pending = [];
    };
    for (const it of rd.items) {
      if (it[0] === "h") { flush(); html += `<h3 class="bh">${esc(it[1])}</h3>`; continue; }
      if (it[0] === "p") { flush(); continue; }
      const v = it[1], ids = (byV[v] || []).filter((id) => notesById[id]), f = fgC[v] || 0;
      para.push(`<span class="bv${ids.length ? " has-note" : ""}${v === focus ? " focus" : ""}" id="v${v}" data-v="${v}"><sup class="bvn">${v}</sup>${esc(it[2]).replace(/\n/g, "<br>")}${ids.length ? `<span class="mk-note" title="Your notes">${ids.length}</span>` : ""}${f ? `<span class="mk-fg" title="Field Guide pages">${f}</span>` : ""}</span>`);
      for (const id of ids) if (!shown.has(id)) { shown.add(id); pending.push(noteMini(notesById[id], `${rd.ch}:${v}`)); }
    }
    flush();
    html += `<p class="muted small attr">${esc(rd.translation.name)} (public domain), shown until NASB 1995 permission comes through. Tap any verse for your notes, Field Guide pages, cross-references and commentary.</p>`;
    return html;
  }
  function bindRead(book, ch, name, focus) {
    $app.querySelectorAll(".bv").forEach((el) => (el.onclick = () => openVerse(book, ch, +el.dataset.v, name)));
    const t = document.getElementById("inline");
    if (t) t.onchange = () => { try { localStorage.setItem("bn-inline", t.checked ? "on" : "off"); } catch (e) { /* no storage */ } route(); };
    if (focus) { const el = document.getElementById("v" + focus); if (el) setTimeout(() => el.scrollIntoView({ block: "center" }), 50); }
  }

  // Treasury of Scripture Knowledge text -> tappable references. Bare "4:18" means the current book.
  function xrefHtml(text, book) {
    let cur = book;
    return String(text || "").split(/\n+/).map((line) => {
      line = line.trim();
      if (!line) return "";
      if (!/\d/.test(line)) return `<div class="xr-key">${esc(line.replace(/\.$/, ""))}</div>`;
      const links = line.split(/\s*;\s*/).map((tok) => {
        let r = Refs.extract(tok)[0];
        if (r) cur = r.book;
        else { const m = tok.match(/^(\d{1,3}):(\d{1,3})(?:[-,](\d{1,3}))?/); if (m) r = { book: cur, ch: +m[1], vs: +m[2], ve: m[3] ? +m[3] : null }; }
        if (!r || !r.ch || r.ch > Refs.chapters(r.book)) return "";
        return `<a class="chip ref" href="#/read/${r.book}/${r.ch}?v=${r.vs || ""}">${esc(Refs.format(r))}</a>`;
      }).join("");
      return links ? `<div class="chips xr">${links}</div>` : "";
    }).join("");
  }

  // ---- Commentary library ----
  function comText(t) {
    const linkRef = (s) => Refs.linkify(s, (all, r) => `<a class="ref" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}">${all}</a>`);
    return String(t || "").split(/\n\s*\n|\n(?=[IVX]+\.\s|\d+\.\s)/).map((p) => p.trim()).filter(Boolean)
      .map((p) => `<p>${linkRef(esc(p)).replace(/\n/g, "<br>")}</p>`).join("");
  }
  const comRange = (e) => (e.vs == null ? "" : e.ve && e.ve !== e.vs ? `${e.chapter}:${e.vs}-${e.ve}` : `${e.chapter}:${e.vs}`);
  // Long entries are trimmed to a preview; tap to read the rest.
  function comEntry(e, open) {
    const label = e.heading || (e.vs == null ? "On the chapter" : "Verse" + (e.ve && e.ve !== e.vs ? "s " : " ") + comRange(e));
    const long = e.body.length > 900;
    return `<div class="com-entry" ${e.vs != null ? `data-vs="${e.vs}" data-ve="${e.ve || e.vs}"` : ""}>
      <div class="com-range">${esc(label)}</div>
      <div class="com-body ${long && !open ? "clip" : ""}">${comText(e.body)}</div>
      ${long && !open ? `<button class="linkish more">Read all</button>` : ""}</div>`;
  }
  function bindMore(root) {
    root.querySelectorAll(".more").forEach((b) => (b.onclick = () => { b.previousElementSibling.classList.remove("clip"); b.remove(); }));
  }
  function comGroups(list, opts = {}) {
    if (!list.length) return "";
    return list.map((c, i) => `<details class="card com" ${opts.openAll || (opts.openFirst && i === 0) ? "open" : ""}>
      <summary><span class="com-title">${esc(c.short || c.title)}</span><span class="muted small">${c.entries.length} entr${c.entries.length === 1 ? "y" : "ies"}</span></summary>
      ${c.entries.map((e) => comEntry(e)).join("")}</details>`).join("");
  }

  async function viewLibrary() {
    setNav("");
    const d = await api("/library");
    const have = Object.fromEntries(d.commentaries.map((c) => [c.slug, c]));
    const job = d.job;
    const running = job && !job.finishedAt;
    const jobHtml = job ? `<div class="card ${job.error ? "warn" : ""}"><b>${running ? "Importing" : job.error ? "Import stopped" : "Imported"} ${esc(job.title)}</b>
      <div class="small muted">${job.done} of ${job.books || "?"} books${job.book && running ? " (now " + esc(job.book) + ")" : ""}, ${job.chapters} chapters, ${job.entries} entries${job.error ? ". " + esc(job.error) : ""}</div></div>` : "";
    const rows = d.catalog.map((c) => {
      const h = have[c.slug];
      return `<div class="card lib-row"><div class="card-title">${esc(c.title)}</div>
        <div class="card-meta">${esc(c.author)}, ${esc(c.year)}  |  ${esc(c.tradition)}</div>
        <div class="row" style="justify-content:space-between;margin-top:6px"><span class="small ${h && h.entries ? "" : "muted"}">${h && h.entries ? `In your library: ${h.books} books, ${h.entries.toLocaleString()} entries` : "Not imported yet"}</span>
        <button class="btn ${h && h.entries ? "" : "primary"}" data-imp="${esc(c.slug)}" ${running ? "disabled" : ""}>${h && h.entries ? "Re-import" : "Import"}</button></div>
        <div class="small muted">${esc(c.license)}</div></div>`;
    }).join("");
    const own = d.commentaries.filter((c) => !d.catalog.some((x) => x.slug === c.slug));
    $app.innerHTML = `<h1>Commentary library</h1>
      <p class="muted small">Commentaries show on each chapter's Commentary tab and when you tap a verse number. Importing a whole-Bible commentary takes a few minutes; you can keep using Darash meanwhile.</p>
      ${jobHtml}<h2>Free commentaries</h2>${rows}
      <h2>Your own</h2>${own.length ? own.map((c) => `<div class="card lib-row"><div class="card-title">${esc(c.title)}</div><div class="card-meta">${esc(c.author)}  |  ${c.books} books, ${c.entries} entries</div></div>`).join("")
        : `<p class="muted small">Commentaries you own (MacArthur, Bible Knowledge Commentary and others) can be added from PDFs or photos. They stay private in your database.</p>`}
      <p class="muted small attr">Free commentaries come from the Free Use Bible API (bible.helloao.org), which publishes public-domain and openly licensed works.</p>`;
    $app.querySelectorAll("[data-imp]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await api("/library/import/" + b.dataset.imp, { method: "POST" }); toast("Import started"); } catch (e) { toast(e.message); }
      viewLibrary();
    }));
    if (running) setTimeout(() => { if (location.hash === "#/library") viewLibrary(); }, 4000);
  }

  // ---- Field Guide (read-only; edited in the Evangelism repo) ----
  const FG_SECTION_LABEL = { objections: "Answer", convictions: "My Conviction", paths: "The Gospel", evidence: "Reason to Believe" };
  let FG_SITE = "";

  function fgInline(s, verses) {
    let out = esc(s);
    out = out.replace(/\[\[([^\]]+)\]\]/g, (m, ref) => {
      const r = ref.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
      return `<button class="vref${verses && verses[r] ? "" : " missing"}" data-ref="${esc(r)}">${esc(r)}</button>`;
    });
    out = out.replace(/\{\{([^|}]+)\|([^}]+)\}\}/g, (m, label, href) => {
      const [sec, id] = href.trim().split("/");
      if (FG_SECTION_LABEL[sec] && id) return `<a href="#/fg/${sec}/${id}">${label}</a>`;
      return FG_SITE ? `<a target="_blank" rel="noopener" href="${esc(FG_SITE)}#/${esc(href.trim())}">${label}</a>` : label;
    });
    out = out.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*]+?)\*/g, "$1<i>$2</i>");
    return out;
  }
  function fgMd(text, verses) {
    if (!text) return "";
    return String(text).trim().split(/\n\s*\n/).map((block) => {
      const groups = [];
      for (const line of block.split("\n").map((l) => l.trim()).filter(Boolean)) {
        const type = /^- /.test(line) ? "ul" : /^\d+\. /.test(line) ? "ol" : "p";
        const last = groups[groups.length - 1];
        if (last && last.type === type) last.lines.push(line); else groups.push({ type, lines: [line] });
      }
      return groups.map((g) => g.type === "p" ? `<p>${g.lines.map((l) => fgInline(l, verses)).join("<br>")}</p>`
        : `<${g.type}>${g.lines.map((l) => `<li>${fgInline(l.replace(/^(- |\d+\. )/, ""), verses)}</li>`).join("")}</${g.type}>`).join("");
    }).join("");
  }
  const fgTitle = (p) => (p.section === "objections" ? `“${p.title}”` : p.title);
  function fgRow(p, extra) {
    return `<a class="card fg-row" href="#/fg/${p.section}/${p.id}">
      <div class="card-meta fg-kind">${esc(FG_SECTION_LABEL[p.section] || "")}${p.category ? "  |  " + esc(p.category) : ""}</div>
      <div class="card-title">${esc(fgTitle(p))}</div>${extra || ""}</a>`;
  }
  function fgList(pages, heading) {
    if (!pages || !pages.length) return "";
    return `<h2 class="fg-head">${esc(heading || "In your Field Guide")}</h2>${pages.map((p) => fgRow(p, p.refs && p.refs.length ? `<div class="card-meta">Cites ${esc(p.refs.slice(0, 4).join(", "))}${p.refs.length > 4 ? " ..." : ""}</div>` : "")).join("")}`;
  }
  function sayAsk(say, ask) {
    const list = (x) => (Array.isArray(x) ? x : x ? [x] : []);
    return list(say).map((s) => `<div class="say"><span class="lbl">Say</span>${fgInline(s)}</div>`).join("")
      + list(ask).map((s) => `<div class="ask"><span class="lbl">Ask</span>${fgInline(s)}</div>`).join("");
  }
  // Tap a verse inside a Field Guide page: its NASB 1995 text and a jump into Darash.
  function bindVerseButtons(verses) {
    $app.querySelectorAll(".vref").forEach((b) => (b.onclick = () => {
      const ref = b.dataset.ref, v = verses[ref], r = Refs.extract(ref)[0];
      sheet(`<h2 style="margin-top:0">${esc(ref)}</h2>
        ${v ? `<p class="verse-text">${esc(v.text)}</p><p class="muted small">NASB 1995</p>` : `<p class="muted">Verse text not in the Field Guide.</p>`}
        <div class="row">${r ? `<a class="btn primary" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}">Study in Darash</a>` : ""}
        <a class="btn" href="#/search?${qs({ q: ref })}">My notes on it</a></div>`);
    }));
  }

  async function viewFG(params) {
    setNav("fg");
    const d = await api("/fg");
    FG_SITE = d.site || "";
    if (!d.sections.length) { $app.innerHTML = `<div class="empty">${esc(d.error)}</div>`; return; }
    const tab = params.get("s") || "objections";
    const sec = d.sections.find((s) => s.id === tab) || d.sections[0];
    let body = "";
    const cats = sec.categories.length ? sec.categories : [""];
    for (const c of cats) {
      const items = sec.items.filter((i) => !c || i.category === c);
      if (!items.length) continue;
      if (c) body += `<div class="verse-group">${esc(c)}</div>`;
      body += items.map((i) => `<a class="card fg-row" href="#/fg/${sec.id}/${i.id}"><div class="card-title">${esc(sec.id === "objections" ? `“${i.title}”` : i.title)}</div>${i.summary ? `<div class="card-snip">${fgInline(i.summary.replace(/\[\[|\]\]/g, ""))}</div>` : ""}</a>`).join("");
    }
    $app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>Field Guide</h1>${FG_SITE ? `<a class="btn" target="_blank" rel="noopener" href="${esc(FG_SITE)}">Open the Field Guide</a>` : ""}</div>
      <p class="muted small">Your evangelism guide, read-only here. Edit it in the Field Guide; changes show up within half an hour.</p>
      <div class="tabs wrap-tabs">${d.sections.map((s) => `<a class="tab ${s.id === sec.id ? "on" : ""}" href="#/fg?s=${s.id}">${esc(s.title)} (${s.items.length})</a>`).join("")}</div>
      ${body}`;
  }

  async function viewFGPage(secId, id, params) {
    setNav("fg");
    const p = await api(`/fg/page/${secId}/${id}`);
    FG_SITE = p.site || "";
    const it = p.item, V = p.verses;
    const view = params.get("view") || "talk";
    let html = "";
    const chips = (refs) => (refs && refs.length ? `<div class="chips">${refs.map((r) => `<button class="vref${V[r] ? "" : " missing"}" data-ref="${esc(r)}">${esc(r)}</button>`).join("")}</div>` : "");
    const secs = (parts) => (parts || []).map((x, i) => `<section class="card fg-sec">${x.heading ? `<h3>${p.item.numbered ? i + 1 + ". " : ""}${esc(x.heading)}</h3>` : ""}${sayAsk(x.say, x.ask)}${fgMd(x.body, V)}${chips((x.verses || []).filter((r) => !(x.body || "").includes(`[[${r}]]`)))}</section>`).join("");
    if (secId === "objections") {
      const toggle = it.talk || it.deep ? `<div class="tabs"><a class="tab ${view === "talk" ? "on" : ""}" href="#/fg/${secId}/${id}">Talk</a><a class="tab ${view === "study" ? "on" : ""}" href="#/fg/${secId}/${id}?view=study">Study</a></div>` : "";
      html += `<div class="card-meta fg-kind">Answer  |  ${esc(it.category || "")}</div>
        <h1>${esc(it.topic || it.title)}</h1>${it.topic ? `<p class="they-say"><span class="lbl">They say</span> “${esc(it.title)}”</p>` : ""}${toggle}`;
      if (view === "talk") {
        html += sayAsk(it.oneLiner, it.askBack);
        if (it.tip) html += `<p class="muted small"><b>Before you answer:</b> ${fgInline(it.tip)}</p>`;
        html += `<section class="card fg-sec"><h3>30-second answer</h3>${fgMd(it.short, V)}</section>`;
        if (it.talk) html += `<section class="card fg-sec">${fgMd(it.talk, V)}</section>`;
      } else {
        if (it.lead) html += `<p class="lead">${fgInline(it.lead, V)}</p>`;
        const facts = [];
        if (it.alsoAsked && it.alsoAsked.length) facts.push(["Also asked", it.alsoAsked.map((a) => `“${esc(a)}”`).join("<br>")]);
        if (it.inBrief) facts.push(["In brief", fgInline(it.inBrief, V)]);
        if (facts.length) html += `<div class="card facts">${facts.map(([l, t]) => `<div class="fact"><span class="lbl">${l}</span><div>${t}</div></div>`).join("")}</div>`;
        html += `<section class="card fg-sec">${fgMd(it.deep || it.short, V)}</section>`;
        if (it.otherViews && it.otherViews.length) html += `<section class="card fg-sec"><h3>Other views</h3>${it.otherViews.map((o) => `<p><b>${esc(o.name)}:</b> ${fgInline(o.text, V)}</p>`).join("")}</section>`;
      }
    } else if (secId === "convictions") {
      html += `<div class="card-meta fg-kind">My Conviction  |  ${esc(it.category || "")}</div><h1>${esc(it.title)}</h1>
        ${it.summary ? `<p class="lead">${fgInline(it.summary, V)}</p>` : ""}${secs(it.parts)}`;
    } else if (secId === "paths") {
      html += `<div class="card-meta fg-kind">The Gospel</div><h1>${esc(it.title)}</h1>
        ${it.summary ? `<div class="lead">${fgMd(it.summary, V)}</div>` : ""}${secs((it.parts || []).filter((x) => !x.detour))}`;
      const side = (it.parts || []).filter((x) => x.detour);
      if (side.length) html += `<h2>Side steps</h2>${side.map((x) => `<section class="card fg-sec"><h3>${esc(x.heading)}</h3>${sayAsk(x.say, x.ask)}${fgMd(x.body, V)}</section>`).join("")}`;
    } else if (secId === "evidence") {
      html += `<div class="card-meta fg-kind">Reason to Believe</div><h1>${esc(it.title)}</h1>
        ${it.lead ? `<p class="lead">${fgInline(it.lead, V)}</p>` : ""}
        ${(it.facts || []).length ? `<div class="card facts">${it.facts.map((f) => `<div class="fact"><span class="lbl">${esc(f.label)}</span><div>${fgInline(f.text, V)}</div></div>`).join("")}</div>` : ""}
        ${secs(it.parts)}${it.tips ? `<section class="card fg-sec"><h3>In conversation</h3>${fgMd(it.tips, V)}</section>` : ""}`;
    }
    if (it.verses && it.verses.length) html += `<h2>Key verses</h2>${chips(it.verses)}`;
    if (it.related && it.related.length) {
      html += `<h2>Related</h2><div class="chips">${it.related.map((r) => {
        const [s, rid] = r.split("/");
        return FG_SECTION_LABEL[s] ? `<a class="chip" href="#/fg/${s}/${rid}">${esc(rid.replace(/-/g, " "))}</a>` : FG_SITE ? `<a class="chip" target="_blank" rel="noopener" href="${esc(FG_SITE)}#/${esc(r)}">${esc(rid.replace(/-/g, " "))}</a>` : "";
      }).join("")}</div>`;
    }
    html += `<p class="muted small attr">${it.sources && it.sources.length ? "Sources: " + esc(it.sources.join(", ")) + ". " : ""}From your Field Guide.${FG_SITE ? ` <a target="_blank" rel="noopener" href="${esc(FG_SITE)}#/${secId}/${id}">Open there</a>` : ""}</p>
      <div class="sheet" id="sheet" hidden></div>`;
    $app.innerHTML = html;
    bindVerseButtons(V);
  }

  // ---- router ----
  async function route() {
    const h = location.hash.replace(/^#/, "") || "/";
    const [p, query] = h.split("?");
    const params = new URLSearchParams(query || "");
    const parts = p.split("/").filter(Boolean);
    window.scrollTo(0, 0);
    SEQ++;
    try {
      if (!parts.length || parts[0] === "search") return await viewSearch(params);
      if (parts[0] === "note") return await viewNote(+parts[1]);
      if (parts[0] === "new") return await viewEdit(null, params);
      if (parts[0] === "edit") return await viewEdit(+parts[1], params);
      if (parts[0] === "books") return await viewBooks();
      if (parts[0] === "book") return await viewBook(+parts[1]);
      if (parts[0] === "read") return await viewChapter(+parts[1], +parts[2], params);
      if (parts[0] === "word") return await viewWord(String(parts[1]).toUpperCase());
      if (parts[0] === "library") return await viewLibrary();
      if (parts[0] === "fg" && parts[1]) return await viewFGPage(parts[1], parts[2], params);
      if (parts[0] === "fg") return await viewFG(params);
      $app.innerHTML = `<div class="empty">Page not found. <a href="#/">Home</a></div>`;
    } catch (e) {
      if (e.message !== "signed out" && e.message !== "stale") $app.innerHTML = `<div class="empty">${esc(e.message)}. <a href="#/">Home</a></div>`;
    }
  }

  window.addEventListener("hashchange", route);
  fetch("/api/me", { credentials: "same-origin" }).then((r) => r.json()).then((me) => (me.signedIn ? route() : showLogin()))
    .catch(() => { $app.innerHTML = '<div class="empty">Cannot reach the server.</div>'; });
})();
