// Darash front end: a small hash-routed single page app, reading first.
// Chrome: a top bar (passage picker, reading settings) and a tab bar (Read, Notes, Search, Guide).
// One panel slides up on phones and docks on the right on wide screens: verse study, word study,
// the passage picker and settings all open in it.
(function () {
  const $app = document.getElementById("app");
  const $top = document.getElementById("top");
  const $tabs = document.getElementById("tabbar");
  const $panel = document.getElementById("panel");
  const $scrim = document.getElementById("scrim");
  let META = null;
  let SEQ = 0; // bumped on every navigation; a page load that finishes after you've moved on is dropped
  let RD = null; // the chapter on screen: { book, ch, name, ...reading data }

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== "" && v != null).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
  const date = (d) => new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const gateway = (label) => "https://www.biblegateway.com/passage/?search=" + encodeURIComponent(label) + "&version=NASB1995";
  const refLabel = (r) => Refs.format({ book: r.book, ch: r.ch, vs: r.vs, ve: r.ve });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* no storage */ } };
  const forget = (k) => { try { localStorage.removeItem(k); } catch (e) { /* no storage */ } };
  const dots = (parts) => parts.filter(Boolean).join('<span class="dot"></span>');

  function toast(msg) {
    document.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2400);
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
    if (!opts.method && !opts.any && my !== SEQ) throw new Error("stale");
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }
  const cache = new Map();
  const cached = (path) => { if (!cache.has(path)) cache.set(path, api(path, { any: true }).catch((e) => { cache.delete(path); throw e; })); return cache.get(path); };

  // ---------- icons (line drawings) ----------
  const ICONS = {
    book: '<path d="M3 5.5c3-1.4 6-1.2 9 .8 3-2 6-2.2 9-.8V19c-3-1.4-6-1.2-9 .8-3-2-6-2.2-9-.8z"/><path d="M12 6.3v13.5"/>',
    note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h7M9 16h5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    home: '<path d="M4 10.5 12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>',
    guide: '<path d="M4 5h16v11h-9l-5 4v-4H4z"/><path d="M8 9.5h8M8 12.5h5"/>',
    print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><path d="M7 14h10v6H7z"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    down: '<path d="m7 10 5 5 5-5"/>', up: '<path d="m7 14 5-5 5 5"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    ext: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
    tag: '<path d="M3.5 12.5V4h8.5l8.5 8.5-8 8z"/><circle cx="8" cy="8.5" r="1.3"/>',
    pin: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    layers: '<path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-3.8 3.8-5.5 7-5.5s6 1.7 7 5.5"/>',
  };
  const icon = (n, cls) => `<svg class="i ${cls || ""}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

  // ---------- reading settings ----------
  let SET = { theme: "auto", size: 1.14, inline: false, ...load("bn-set", {}) };
  const darkQ = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
  function applySettings() {
    const t = SET.theme === "auto" ? (darkQ && darkQ.matches ? "night" : "paper") : SET.theme;
    document.documentElement.dataset.theme = t;
    document.documentElement.style.setProperty("--read-size", SET.size + "rem");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim() || "#fbf8f2";
    save("bn-set", SET);
  }
  if (darkQ && darkQ.addEventListener) darkQ.addEventListener("change", () => SET.theme === "auto" && applySettings());

  // ---------- chrome ----------
  const lastRead = () => load("bn-last", null);
  const readHref = () => { const l = lastRead(); return l ? `#/read/${l.book}/${l.ch}` : "#/read/43/1"; };
  function chrome(tab, top = {}) {
    document.body.classList.remove("signed-out");
    const TABS = [["read", "Read", "book", readHref()], ["notes", "Notes", "note", "#/notes"], ["search", "Home", "home", "#/"], ["fg", "Guide", "guide", "#/fg"]];
    $tabs.innerHTML = TABS.map(([id, label, ic, href]) => `<a href="${href}" class="${id === tab ? "on" : ""}">${icon(ic)}<span>${label}</span></a>`).join("");
    $top.innerHTML = `<div class="slot">${top.left || ""}</div><div class="mid">${top.mid || ""}</div><div class="slot r">${top.right || ""}</div>`;
    $app.className = "wrap" + (top.read ? " read" : "");
  }
  const backBtn = (fallback) => `<button class="icon-btn" data-act="back" data-fallback="${esc(fallback || "#/")}" aria-label="Back">${icon("left")}</button>`;
  const newBtn = (passage) => `<a class="icon-btn" href="#/new${passage ? "?" + qs({ passage }) : ""}" aria-label="New note">${icon("plus")}</a>`;
  $top.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "back") { if (history.length > 1 && document.referrer !== location.href) history.back(); else location.hash = b.dataset.fallback; }
    if (b.dataset.act === "picker") openPicker(RD ? RD.book : 0, RD ? RD.ch : 0);
    if (b.dataset.act === "settings") openSettings();
  });

  // ---------- panel ----------
  let onPanelClose = null;
  function openPanel(html, opts = {}) {
    if (onPanelClose) { const f = onPanelClose; onPanelClose = null; f(); }
    $panel.className = "panel" + (opts.short ? " short" : "") + ($panel.hidden ? "" : " show");
    $panel.innerHTML = `<div class="grip"></div>${html}`;
    if ($panel.hidden) {
      $panel.hidden = false; $scrim.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => { $panel.classList.add("show"); $scrim.classList.add("show"); }));
    }
    document.body.classList.add("panel-open");
    onPanelClose = opts.onClose || null;
    return $panel;
  }
  function closePanel() {
    if ($panel.hidden) return;
    $panel.classList.remove("show"); $scrim.classList.remove("show");
    document.body.classList.remove("panel-open");
    setTimeout(() => { if (!$panel.classList.contains("show")) { $panel.hidden = true; $scrim.hidden = true; $panel.innerHTML = ""; } }, 280);
    if (onPanelClose) { const f = onPanelClose; onPanelClose = null; f(); }
  }
  const panelHead = (title, extra) => `<div class="ph"><div class="ttl">${title}</div><div class="row" style="gap:0;flex-wrap:nowrap">${extra || ""}<button class="icon-btn" data-close aria-label="Close">${icon("x")}</button></div></div>`;
  $scrim.onclick = closePanel;
  $panel.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closePanel(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePanel(); });
  (() => { // drag the grip or header down to close (phones)
    let y0 = null;
    $panel.addEventListener("touchstart", (e) => { y0 = e.target.closest(".grip,.ph") ? e.touches[0].clientY : null; }, { passive: true });
    $panel.addEventListener("touchend", (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 60) closePanel(); y0 = null; });
  })();

  // ---------- text rendering ----------
  // Light formatting: paragraphs, "- " bullets, "# " headings, "> " quotes, **bold**, *italic*, linked references.
  function render(text) {
    const inline = (s) => Refs.linkify(esc(s), (all, r) => `<a class="ref" href="#/read/${r.book}/${r.ch || 1}${r.vs ? "?v=" + r.vs : ""}">${all}</a>`)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>");
    const out = [];
    let list = null, para = [];
    const flush = () => {
      if (para.length) out.push(/^\*\*(Application|Apply|Pray):?\*\*/i.test(para[0]) ? `<div class="app">${para.map(inline).join("<br>")}</div>` : "<p>" + para.map(inline).join("<br>") + "</p>");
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
    if (n.body == null) return esc(n.snippet || "");
    const text = String(n.body || "").split(/\r?\n/).map((l) => l.trim().replace(/^(#{1,3}|[-*]|>)\s+/, ""))
      .join(" ").replace(/\*\*?/g, "").replace(/\s+/g, " ").trim();
    let i = 0;
    const words = String(q || "").toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    for (const w of words) { const j = text.toLowerCase().indexOf(w); if (j >= 0) { i = Math.max(0, j - 60); break; } }
    let s = esc(text.slice(i, i + 220)) + (text.length > i + 220 ? "..." : "");
    if (i > 0) s = "..." + s;
    if (words.length) s = s.replace(new RegExp("(" + words.map((w) => esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gi"), "<mark>$1</mark>");
    return s;
  }

  // What kind of note this is, from its tags: an overview, a word study, homework answers.
  function kindOf(n) {
    const k = kindRaw(n);
    return k && String(n.title || "").toLowerCase().includes(k.toLowerCase().slice(0, 8)) ? "" : k;
  }
  function kindRaw(n) {
    const t = n.tags || [];
    if (t.includes("overview")) return "Overview";
    if (t.includes("word-study")) return "Word study";
    if (t.includes("homework")) return "Homework";
    return "";
  }
  const studyHref = (name) => "#/study/" + encodeURIComponent(name);
  // A short label for the passages a study covers: "Matthew 6", "Matthew 8-10", "John 11, 14", "9 books".
  function spanLabel(refs) {
    const byBook = new Map();
    for (const r of refs || []) { if (!byBook.has(r.book)) byBook.set(r.book, new Set()); byBook.get(r.book).add(r.ch); }
    if (!byBook.size) return "";
    if (byBook.size > 2) return "Topical";
    return [...byBook].map(([b, chs]) => {
      const c = [...chs].sort((x, y) => x - y);
      const runs = [];
      for (const x of c) { const last = runs[runs.length - 1]; if (last && x === last[1] + 1) last[1] = x; else runs.push([x, x]); }
      return `${Refs.name(b)} ${runs.map(([a, z]) => (a === z ? a : a + "-" + z)).join(", ")}`;
    }).join("; ");
  }

  // One note in a list. "at" overrides the gold passage label (e.g. "6:1-4" inside a book list).
  // Shows the note's study (or its source), so you can tell where it came from.
  function noteItem(n, q, at, o = {}) {
    const main = (n.refs || []).filter((r) => r.main).map(refLabel);
    const title = n.title || n.passage || main[0] || "Untitled note";
    const where = at || (n.passage && n.passage !== title ? n.passage : "");
    const kind = kindOf(n);
    const s = snippet(n, q);
    const from = o.noStudy ? "" : n.study ? `${icon("layers", "xs")}${esc(n.study)}` : esc(n.source);
    return `<a class="item" href="#/note/${n.id}"><div class="t">${kind ? `<span class="kind">${kind}</span>` : ""}${esc(title)}</div>
      <div class="m">${dots([where ? `<span class="on">${esc(where)}</span>` : "", o.date ? esc(date(n.updated_at)) : "", o.topics ? `<span class="k">${esc(o.topics.join(", "))}</span>` : ""])}</div>
      ${from ? `<div class="from">${from}</div>` : ""}
      ${s ? `<div class="s">${s}</div>` : ""}</a>`;
  }

  async function meta() {
    if (!META) META = await api("/meta", { any: true });
    return META;
  }

  // ---------- sign in ----------
  function showLogin() {
    closePanel();
    document.body.classList.add("signed-out");
    $app.className = "wrap";
    $app.innerHTML = `<form class="login" id="login">
      <div class="mark">Darash</div><p class="tag">Seek, study, write it down.</p>
      <div class="field"><input type="password" id="pw" placeholder="Password" autocomplete="current-password" autofocus></div>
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

  // ---------- home and search ----------
  async function viewSearch(params) {
    const q = params.get("q") || "", source = params.get("source") || "", tag = params.get("tag") || "";
    const filtering = q || source || tag;
    chrome("search", { mid: filtering ? "Search" : '<span style="font-family:var(--serif);font-size:1.15rem">Darash</span>', right: newBtn() });
    const m = await meta();
    const link = (o) => "#/search?" + qs({ q, source, tag, ...o });
    $app.innerHTML = `
      <form class="searchbar" id="sf">${icon("search", "sm")}<input type="search" id="q" placeholder="Verse or topic: Rom 8:28, assurance" value="${esc(q)}" autocomplete="off" enterkeyhint="search"></form>
      ${filtering ? `<div class="chips">${source ? `<a class="chip on" href="${link({ source: "" })}">${esc(source)} ${icon("x", "sm")}</a>` : ""}${tag ? `<a class="chip on" href="${link({ tag: "" })}">#${esc(tag)} ${icon("x", "sm")}</a>` : ""}</div>` : ""}
      <div id="results"><p class="muted small">Loading...</p></div>`;
    document.getElementById("sf").onsubmit = (e) => {
      e.preventDefault();
      const v = document.getElementById("q").value.trim();
      location.hash = v || source || tag ? "#/search?" + qs({ q: v, source, tag }) : "#/";
    };
    const data = await api("/notes?" + qs({ q, source, tag }));
    const $r = document.getElementById("results");
    if (data.kind === "recent" && !source && !tag) {
      const last = lastRead();
      const st = await api("/studies").catch(() => ({ studies: [] }));
      const studyRow = (x) => `<a class="item row-item" href="${studyHref(x.study)}"><div style="min-width:0"><div class="t study-t">${esc(x.study)}</div>${x.subtitle ? `<div class="sub-l">${esc(x.subtitle)}</div>` : ""}
          <div class="m">${dots([spanLabel(x.refs) ? `<span class="on">${esc(spanLabel(x.refs))}</span>` : "", plural(x.n, "section"), esc(x.source)])}</div></div>${icon("right", "sm")}</a>`;
      const loose = data.notes.filter((n) => !n.study).slice(0, 4);
      $r.innerHTML = (last ? `<a class="continue" href="#/read/${last.book}/${last.ch}"><div><div class="eyebrow">Continue reading</div><div class="ref">${esc(last.label)}</div></div>${icon("right")}</a>` : "")
        + (st.studies.length ? `<div class="group-h"><h2 style="margin:0">Your studies</h2><a href="#/notes">All ${st.studies.length}</a></div><div class="list">${st.studies.slice(0, 5).map(studyRow).join("")}</div>` : "")
        + (loose.length ? `<div class="group-h"><h2 style="margin:0">Single notes</h2><a href="#/notes?by=recent">Recent</a></div><div class="list">${loose.map((n) => noteItem(n, "", "", { date: true, noStudy: true })).join("")}</div>` : "")
        + (!st.studies.length && !data.notes.length ? `<div class="empty">No notes yet. Open a chapter, tap a verse number and write your first one.</div>` : "")
        + (m.topics.length ? `<h2>Topics</h2><div class="chips">${m.topics.slice(0, 14).map((t) => `<a class="chip" href="#/search?${qs({ tag: t.tag })}">${esc(t.tag)} <span class="n">${t.n}</span></a>`).join("")}</div>` : "")
        + `<h2>Library</h2><div class="list">
            <a class="item row-item" href="#/books">${icon("grid")}<div class="t" style="flex:1">Books of the Bible</div>${icon("right", "sm")}</a>
            <a class="item row-item" href="#/library">${icon("layers")}<div class="t" style="flex:1">Commentaries</div>${icon("right", "sm")}</a>
            <a class="item row-item" href="#/fg">${icon("guide")}<div class="t" style="flex:1">Field Guide</div>${icon("right", "sm")}</a></div>`
        + `<p class="attr row"><a href="/api/export.md">Export notes (Markdown)</a><span class="dot"></span><a href="/api/export.json">Backup (JSON)</a><span class="dot"></span><button class="linkish" id="signout" style="font-size:inherit">Sign out</button></p>`;
      const so = document.getElementById("signout");
      so.onclick = async () => { await api("/logout", { method: "POST" }).catch(() => {}); showLogin(); };
      return;
    }
    let head = "";
    if (data.kind === "ref") {
      const r = data.ref;
      head = `<div class="group-h" style="margin-top:6px"><b>${esc(data.label)}</b>
        <span class="row">${r.ch ? `<a class="btn" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}">Read</a>` : `<a class="btn" href="#/book/${r.book}">Chapters</a>`}<a class="btn" href="#/new?${qs({ passage: data.label })}">Add note</a></span></div>`;
      if (r.ch && r.vs && !r.ch2) {
        const t = await api(`/text/${r.book}/${r.ch}?${qs({ v: r.vs, ve: r.ve || "" })}`).catch(() => null);
        if (t && t.text) head += `<div class="passage-text">${esc(t.text)} <span class="faint tiny">${esc(t.translation)}</span></div>`;
      }
    } else if (data.kind === "text") {
      const kv = data.keyVerses || [], fgN = (data.fieldGuide || []).length, cN = (data.commentary || []).length;
      head = `<h1 style="margin-top:4px">${esc(q)}</h1><p class="muted small">${[plural(data.notes.length, "note"), fgN ? plural(fgN, "Field Guide page") : "", kv.length ? plural(kv.length, "key verse") : "", cN ? plural(cN, "commentary entry", "commentary entries") : ""].filter(Boolean).join(", ")}</p>`
        + (kv.length ? `<h2>Key verses</h2><div class="list">${kv.map((k) => `<a class="item" href="#/read/${k.book}/${k.ch}?v=${k.vs}"><div class="t" style="color:var(--gold)">${esc(k.label)}</div>${k.text ? `<div class="s" style="-webkit-line-clamp:3">${esc(k.text)}</div>` : ""}<div class="m">${dots([k.notes ? plural(k.notes, "note") : "", k.fg ? `<span class="k">${k.fg} Field Guide</span>` : ""])}</div></a>`).join("")}</div>` : "");
    }
    const comHits = (data.commentary || []).map((c) => {
      const ref = `${Refs.name(c.book)} ${c.chapter}${c.vs ? ":" + c.vs + (c.ve && c.ve !== c.vs ? "-" + c.ve : "") : ""}`;
      const snip = esc(c.snippet || "").replace(/&lt;&lt;/g, "<mark>").replace(/&gt;&gt;/g, "</mark>");
      return `<a class="item" href="#/read/${c.book}/${c.chapter}?tab=commentary&c=${encodeURIComponent(c.slug)}${c.vs ? "&v=" + c.vs : ""}">
        <div class="t">${esc(ref)}</div><div class="m"><span class="k">${esc(c.short || c.title)}</span></div><div class="s">${snip}</div></a>`;
    }).join("");
    const notesHtml = data.notes.length ? `${data.kind === "text" || data.kind === "ref" ? "<h2>Your notes</h2>" : ""}<div class="list">${data.notes.map((n) => noteItem(n, data.kind === "text" ? q : "")).join("")}</div>` : "";
    $r.innerHTML = head + (notesHtml || (fgList(data.fieldGuide) || comHits ? "" : `<div class="empty">Nothing found.</div>`))
      + fgList(data.fieldGuide, "From your Field Guide") + (comHits ? `<h2>In your commentaries</h2><div class="list">${comHits}</div>` : "");
  }

  // ---------- one note ----------
  async function viewNote(id) {
    chrome("notes", { left: backBtn("#/notes"), right: `<a class="icon-btn" href="#/edit/${id}"><span class="lbl">Edit</span></a>` });
    const n = await api("/notes/" + id);
    const main = n.refs.filter((r) => r.main), other = n.refs.filter((r) => !r.main);
    const first = main[0] || other[0];
    const sn = n.studyNav;
    const kind = kindOf(n);
    const chip = (r, cls) => `<a class="chip ${cls}" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}">${esc(refLabel(r))}</a>`;
    const partLink = (p, dir) => p ? `<a class="${dir === "next" ? "n" : ""}" href="#/note/${p.id}"><span>${dir === "next" ? "Next section" : "Previous section"}</span>${esc(p.title || p.passage || "Untitled")}</a>` : "";
    $app.innerHTML = `
      ${sn ? `<a class="crumb" href="${studyHref(n.study)}">${icon("layers", "sm")}<span><span class="faint">Section ${sn.index} of ${sn.total} in</span> ${esc(n.study)}</span></a>` : ""}
      <div class="note-head">${kind ? `<div class="eyebrow" style="color:var(--teal)">${kind}</div>` : ""}${n.passage ? `<div class="passage">${esc(n.passage)}</div>` : ""}
        <h1>${esc(n.title || (main[0] ? refLabel(main[0]) : "Untitled note"))}</h1>
        <div class="m">${dots([`<a href="#/search?${qs({ source: n.source })}">${esc(n.source)}</a>`, esc(date(n.updated_at))])}</div></div>
      <div id="ptext"></div>
      <div class="note-body">${render(n.body) || '<p class="muted">(no text)</p>'}</div>
      <div class="filed">
        <span class="lbl">Filed under</span>${main.length ? `<div class="chips">${main.map((r) => chip(r, "main")).join("")}</div>` : `<div class="muted small">No main passage. Add one (Edit, Passage) to file this note under its verses.</div>`}
        ${other.length ? `<span class="lbl">Also shows on</span><div class="chips">${other.map((r) => chip(r, "ref")).join("")}</div>` : ""}
        ${n.tags.length ? `<span class="lbl">Topics</span><div class="chips">${n.tags.map((t) => `<a class="chip" href="#/search?${qs({ tag: t })}">${esc(t)}</a>`).join("")}</div>` : ""}
      </div>
      <div class="row">
        <a class="btn primary" href="#/edit/${n.id}">Edit</a>
        ${first ? `<a class="btn" href="#/read/${first.book}/${first.ch}${first.vs ? "?v=" + first.vs : ""}">${icon("book")}Read ${esc(Refs.name(first.book))} ${first.ch}</a>` : ""}
        <button class="btn danger" id="del">Delete</button>
      </div>
      ${sn && (sn.prev || sn.next) ? `<div class="pager">${partLink(sn.prev, "prev")}${partLink(sn.next, "next")}</div>` : ""}
      <div id="conn"></div><p class="attr">Created ${esc(date(n.created_at))}</p>`;
    api(`/notes/${n.id}/connected`).then((c) => {
      const el = document.getElementById("conn");
      if (!el) return;
      // The passage is folded away: notes usually quote it already.
      if (c.passageText && c.passageText.text) document.getElementById("ptext").innerHTML = `<details class="ptext"><summary>${icon("book", "sm")}Show ${n.refs.filter((r) => r.main).length > 1 ? "the verses" : esc(n.passage || "the passage")}</summary><div class="passage-text">${esc(c.passageText.text)} <span class="faint tiny">BSB</span></div></details>`;
      let h = "";
      if (c.sameVerses.length) h += `<h2>Other notes on these verses</h2><div class="list">${c.sameVerses.map((x) => noteItem(x, "", x.on)).join("")}</div>`;
      h += fgList(c.fieldGuide, "Field Guide on these verses");
      if (c.fieldGuideTopic && c.fieldGuideTopic.length) h += fgList(c.fieldGuideTopic, "Field Guide on this topic");
      if (c.sameTags.length) h += `<h2>On the same topics</h2><div class="list">${c.sameTags.map((x) => noteItem(x, "", "", { topics: x.shared })).join("")}</div>`;
      el.innerHTML = h;
    }).catch(() => {});
    document.getElementById("del").onclick = async () => {
      if (!confirm("Delete this note? This cannot be undone.")) return;
      await api("/notes/" + n.id, { method: "DELETE" });
      META = null;
      toast("Note deleted");
      location.hash = "#/notes";
    };
  }

  // ---------- editor ----------
  async function viewEdit(id, params) {
    chrome("notes", { left: `<a class="icon-btn" href="${id ? "#/note/" + id : "#/notes"}" id="cancel"><span class="lbl">Cancel</span></a>`, mid: id ? "Edit note" : "New note",
      right: `<button class="icon-btn" id="topsave"><span class="lbl" style="color:var(--gold)">Save</span></button>` });
    const m = await meta();
    // Unsaved work is kept on this device (new notes and edits alike) until it is saved or discarded.
    const DRAFT = id ? "bn-draft-" + id : "bn-draft";
    const draft = load(DRAFT, null);
    const hasText = (d) => d && ((d.body || "").trim() || (d.title || "").trim());
    let n = id ? await api("/notes/" + id) : null;
    let banner = "";
    if (id) {
      if (hasText(draft) && (draft.body !== n.body || draft.title !== n.title || draft.passage !== n.passage)) {
        n = { ...n, ...draft };
        banner = `<div class="card warn small">Restored changes you hadn't saved. <button class="linkish" id="discard">Discard them</button></div>`;
      }
    } else if (params.get("passage") && hasText(draft)) {
      n = { title: "", passage: params.get("passage"), body: "", source: params.get("source") || "Personal study", tags: [], study: params.get("study") || "" };
      banner = `<div class="card warn small">You have an unsaved note${draft.passage ? " on " + esc(draft.passage) : ""}. Typing here replaces it. <button class="linkish" id="opendraft">Open it instead</button></div>`;
    } else {
      n = hasText(draft) ? draft : { title: "", passage: params.get("passage") || "", body: "", source: params.get("source") || "Personal study", tags: [], study: params.get("study") || "" };
    }
    $app.innerHTML = `${banner}
      <form id="ef">
        <div class="field"><label for="passage">Passage</label>
          <input type="text" id="passage" placeholder="Matthew 8:1-4" value="${esc(n.passage)}" autocomplete="off">
          <div class="hint">The verses this note is about. It is filed there.</div></div>
        <div class="field"><label for="title">Title</label>
          <input type="text" id="title" placeholder="Optional" value="${esc(n.title)}"></div>
        <div class="field"><label for="study">Study</label>
          <input type="text" id="study" placeholder="e.g. Matthew 11: Come to Me" value="${esc(n.study || "")}" list="studylist" autocomplete="off">
          <datalist id="studylist">${(m.studies || []).map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
          <div class="hint">Notes from the same lesson or sermon go in one study, in order. Leave blank for a one-off note.</div></div>
        <div class="field"><label for="body">Notes</label>
          <textarea id="body" placeholder="Write freely. Any verse you mention (Rom 8:28, or just 8:3 for this book) links this note to that verse too.">${esc(n.body)}</textarea>
          <div class="detected" id="detected"></div></div>
        <div class="row field" style="align-items:flex-start">
          <div style="flex:1;min-width:150px"><label for="source">Source</label>
            <select id="source">${m.sources.map((s) => `<option ${s === n.source ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
          <div style="flex:2;min-width:180px"><label for="tags">Topics</label>
            <input type="text" id="tags" placeholder="faith, healing" value="${esc((n.tags || []).join(", "))}" list="taglist" autocomplete="off">
            <datalist id="taglist">${m.tags.map((t) => `<option value="${esc(t.tag)}">`).join("")}</datalist></div>
        </div>
        <div class="row between">
          <button class="btn primary" type="submit" id="savebtn">Save note</button>
          <span class="faint tiny">"- " bullet, "# " heading, "> " quote, **bold**</span>
        </div>
      </form>`;
    const $ = (s) => document.getElementById(s);
    const values = () => ({ passage: $("passage").value, title: $("title").value, source: $("source").value, tags: $("tags").value, body: $("body").value, study: $("study").value });
    const asDraft = (v) => ({ ...v, tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean) });
    let dirty = false;
    const detect = () => {
      const v = values();
      const mainR = Refs.extract(v.passage);
      const main = mainR.map(Refs.format);
      const other = Refs.extractIn(v.title + "\n" + v.body, mainR[0] && mainR[0].book).map(Refs.format).filter((x) => !main.includes(x));
      $("detected").innerHTML = main.length || other.length
        ? (main.length ? `Filed under <div class="chips">${main.map((x) => `<span class="chip main">${esc(x)}</span>`).join("")}</div>` : "")
          + (other.length ? `Also shows on <div class="chips">${other.slice(0, 30).map((x) => `<span class="chip ref">${esc(x)}</span>`).join("")}${other.length > 30 ? '<span class="chip">...</span>' : ""}</div>` : "")
        : "No verses yet. Fill in Passage to file this note.";
      if (dirty) save(DRAFT, asDraft(v));
    };
    ["passage", "title", "body", "tags", "source", "study"].forEach((k) => $(k).addEventListener("input", () => { dirty = true; detect(); }));
    detect();
    if ($("discard")) $("discard").onclick = () => { forget(DRAFT); route(); };
    if ($("opendraft")) $("opendraft").onclick = () => { location.hash = "#/new"; };
    if (!id && !n.passage) $("passage").focus(); else if (!id) $("body").focus();
    const saveNote = async (e) => {
      if (e) e.preventDefault();
      const v = values();
      if (!v.body.trim() && !v.title.trim()) return toast("Write something first");
      const btn = $("savebtn");
      if (btn.disabled) return;
      btn.disabled = true; btn.textContent = "Saving...";
      save(DRAFT, asDraft(v)); // kept until the server confirms, so a dropped connection loses nothing
      let saved;
      try {
        saved = id ? await api("/notes/" + id, { method: "PUT", body: v }) : await api("/notes", { method: "POST", body: v });
      } catch (err) {
        if (err.message !== "signed out") toast(/fetch|network/i.test(err.message) ? "Not saved: no connection. Your text is kept on this device." : "Not saved: " + err.message);
        if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = "Save note"; }
        return;
      }
      forget(DRAFT);
      META = null; cache.clear();
      toast("Saved");
      location.hash = "#/note/" + saved.id;
    };
    $("ef").onsubmit = saveNote;
    $("topsave").onclick = saveNote;
    $("cancel").onclick = (e) => {
      if (dirty && !confirm("Discard your changes?")) { e.preventDefault(); return; }
      if (dirty) forget(DRAFT);
    };
    $("body").addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "s") saveNote(e); });
  }

  // ---------- notes library: studies first, then books, topics, recent ----------
  async function viewNotes(params) {
    chrome("notes", { mid: "Notes", right: newBtn() });
    const by = params.get("by") || "study";
    const [o, st, recent] = await Promise.all([api("/notes-overview"), by === "study" ? api("/studies") : null, by === "recent" || by === "loose" ? api("/notes?limit=300") : null]);
    const seen = load("bn-how2", false);
    const how = `<details class="how-box" ${seen ? "" : "open"} id="how"><summary>How your notes are organized</summary>
      <div class="how">
        <span class="b n">${icon("layers")}</span><div><b>Studies.</b> Each study sheet (a Precept lesson, a sermon) is kept whole, in its sections, in order. Open one to read it like the printed sheet, or print it.</div>
        <span class="b g">${icon("pin")}</span><div><b>Verses.</b> Each note is also filed under its passage, so it shows up when you read those verses (a small gold mark by the verse number).</div>
        <span class="b t">${icon("tag")}</span><div><b>Topics.</b> Tags like "prayer" or "worry" pull notes together across studies.</div>
      </div></details>`;
    const seg = `<div class="seg">${[["study", "Studies"], ["book", "Bible"], ["topic", "Topics"], ["recent", "Recent"]].map(([k, l]) => `<a class="${k === by || (by === "loose" && k === "study") ? "on" : ""}" href="#/notes?by=${k}">${l}</a>`).join("")}</div>`;
    let body = "";
    if (by === "study") {
      const groups = {};
      for (const x of st.studies) (groups[x.source] = groups[x.source] || []).push(x);
      body = !st.studies.length ? `<div class="empty">No studies yet. Give notes a Study name when you write them.</div>`
        : Object.entries(groups).map(([src, list]) => `<h2>${esc(src)}</h2><div class="list">${list.map((x) => `<a class="item row-item" href="${studyHref(x.study)}">
            <div style="min-width:0"><div class="t study-t">${esc(x.study)}</div>${x.subtitle ? `<div class="sub-l">${esc(x.subtitle)}</div>` : ""}<div class="m">${dots([spanLabel(x.refs) ? `<span class="on">${esc(spanLabel(x.refs))}</span>` : "", plural(x.n, "section"), esc(date(x.last))])}</div></div>${icon("right", "sm")}</a>`).join("")}</div>`).join("");
      if (st.loose) body += `<h2>Single notes</h2><a class="item row-item" href="#/notes?by=loose"><div class="t">${plural(st.loose, "note")} not in a study</div>${icon("right", "sm")}</a>`;
    } else if (by === "loose") {
      const list = recent.notes.filter((n) => !n.study);
      body = `<h2>Notes not in a study</h2>` + (list.length ? `<div class="list">${list.map((n) => noteItem(n, "", "", { date: true })).join("")}</div>` : `<div class="empty">None.</div>`);
    } else if (by === "book") {
      const row = (b) => `<a class="item row-item bk-item" href="#/notes/book/${b.book}"><div class="t">${esc(b.name)}</div>
          <span class="count">${b.filed ? plural(b.filed, "note") : ""}${b.filed && b.mentioned ? " + " : ""}${b.mentioned ? b.mentioned + " mention" + (b.mentioned === 1 ? "" : "s") : ""}</span></a>`;
      const ot = o.books.filter((b) => b.book <= 39), nt = o.books.filter((b) => b.book > 39);
      body = `<p class="faint small">"Notes" are filed in that book; "mentions" are notes elsewhere that cite it.</p>`
        + (ot.length ? `<h2>Old Testament</h2><div class="list">${ot.map(row).join("")}</div>` : "") + (nt.length ? `<h2>New Testament</h2><div class="list">${nt.map(row).join("")}</div>` : "");
    } else if (by === "topic") {
      body = o.tags.length ? `<div class="chips" style="gap:8px">${o.tags.map((t) => `<a class="chip" href="#/search?${qs({ tag: t.tag })}">${esc(t.tag)} <span class="n">${t.n}</span></a>`).join("")}</div>`
        : `<div class="empty">No topics yet.</div>`;
    } else {
      body = recent.notes.length ? `<div class="list">${recent.notes.map((n) => noteItem(n, "", "", { date: true })).join("")}</div>` : `<div class="empty">No notes yet.</div>`;
    }
    $app.innerHTML = `<h1>Notes</h1><p class="muted small" style="margin-top:0">${plural(o.total, "note")}${st ? ` in ${plural(st.studies.length, "study", "studies")}` : ""}</p>${how}${seg}${body}<a class="fab" href="#/new" aria-label="New note">${icon("plus")}</a>`;
    document.getElementById("how").addEventListener("toggle", (e) => { if (!e.target.open) save("bn-how2", true); });
  }

  // A study reads like the handout it came from: contents first, or every part in order.
  async function viewStudy(name, params) {
    const view = params.get("view") || "sheet";
    const editing = view === "edit";
    chrome("notes", { left: backBtn(editing ? studyHref(name) : "#/notes"), mid: editing ? "Arrange study" : "Study",
      right: editing ? `<button class="icon-btn" id="stsave"><span class="lbl" style="color:var(--gold)">Done</span></button>` : `<a class="icon-btn" href="${studyHref(name)}?view=edit"><span class="lbl">Arrange</span></a>` });
    const d = await api("/studies/" + encodeURIComponent(name));
    const notes = d.notes;
    const refs = notes.flatMap((n) => n.refs.filter((r) => r.main).map((r) => ({ book: r.book, ch: r.ch })));
    const span = spanLabel(refs);
    const first = refs[0];
    const source = notes[0].source;
    const sheetMode = view === "sheet";
    const tabs = `<div class="seg no-print" style="margin-top:14px">${[["sheet", "Sheet"], ["contents", "Sections"]].map(([k, l]) => `<a class="${view === k ? "on" : ""}" href="${studyHref(name)}${k === "sheet" ? "" : "?view=" + k}">${l}</a>`).join("")}</div>`;
    const tools = `<div class="row no-print" style="margin:12px 0 4px">${first && span !== "Topical" ? `<a class="btn" href="#/read/${first.book}/${first.ch}">${icon("book")}Read ${esc(Refs.name(first.book))} ${first.ch}</a>` : ""}<button class="btn" id="print">${icon("print")}Print</button><a class="btn" href="#/new?${qs({ study: name, source })}">${icon("plus")}Add a section</a></div>`;
    const head = sheetMode ? `<header class="sheet-top"><h1 class="sheet-title">${esc(name)}</h1>${d.subtitle ? `<p class="sheet-sub">${esc(d.subtitle)}</p>` : ""}
      <div class="sheet-meta no-print">${dots([esc(source), plural(notes.length, "section"), span === "Topical" ? "" : esc(span)])}</div></header>${tools}${tabs}`
      : `<div class="eyebrow">${esc(source)}</div><h1>${esc(name)}</h1>${d.subtitle ? `<p class="sheet-sub">${esc(d.subtitle)}</p>` : ""}
      <div class="note-head"><div class="m">${dots([span ? `<span style="color:var(--gold);font-weight:650">${esc(span)}</span>` : "", plural(notes.length, "section"), esc(date(notes.reduce((a, n) => (n.updated_at > a ? n.updated_at : a), notes[0].updated_at)))])}</div></div>
      ${tools}${tabs}`;
    let body;
    if (editing) {
      $app.innerHTML = `<h1>Arrange study</h1>
        <div class="field"><label for="stname">Name</label><input type="text" id="stname" value="${esc(name)}" list="stlist" autocomplete="off">
          <datalist id="stlist">${((await meta()).studies || []).filter((x) => x !== name).map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
          <div class="hint">Type another study's name to merge this one into it.</div></div>
        <div class="field"><label for="stsub">Subtitle</label><input type="text" id="stsub" value="${esc(d.subtitle || "")}" placeholder="Optional, shown under the title"></div>
        <h2>Order</h2><ol class="arrange" id="arr">${notes.map((n) => `<li data-id="${n.id}"><span class="t">${kindOf(n) ? `<span class="kind">${kindOf(n)}</span>` : ""}${esc(n.title || n.passage || "Untitled")}</span>
          <button class="icon-btn" data-mv="-1" aria-label="Move up">${icon("up", "sm")}</button><button class="icon-btn" data-mv="1" aria-label="Move down">${icon("down", "sm")}</button></li>`).join("")}</ol>
        <p class="faint small">To take a note out of the study, open it, choose Edit and clear its Study box.</p>`;
      const arr = document.getElementById("arr");
      arr.onclick = (e) => {
        const b = e.target.closest("[data-mv]"); if (!b) return;
        const li = b.closest("li");
        if (+b.dataset.mv < 0 && li.previousElementSibling) arr.insertBefore(li, li.previousElementSibling);
        else if (+b.dataset.mv > 0 && li.nextElementSibling) arr.insertBefore(li.nextElementSibling, li);
        li.classList.add("moved"); setTimeout(() => li.classList.remove("moved"), 400);
      };
      document.getElementById("stsave").onclick = async () => {
        const ids = [...arr.children].map((li) => +li.dataset.id);
        await api("/studies/" + encodeURIComponent(name) + "/order", { method: "PUT", body: { ids } });
        let to = document.getElementById("stname").value.trim() || name;
        to = (await api("/studies/" + encodeURIComponent(name), { method: "PUT", body: { name: to, subtitle: document.getElementById("stsub").value } })).name;
        META = null; cache.clear(); toast("Saved");
        location.hash = studyHref(to);
      };
      return;
    }
    if (sheetMode) {
      // The study as one page, laid out like the printed sheet: each section's heading, then its text.
      body = `<article class="sheet">${notes.map((n) => {
        const t = n.title || n.passage || "Untitled";
        return `<section class="sheet-sec" id="s${n.id}"><h2 class="sheet-h"><span>${esc(t)}</span><a class="no-print" href="#/note/${n.id}" aria-label="Open this section">${icon("edit", "xs")}</a></h2>
<div class="note-body">${render(n.body)}</div></section>`;
      }).join("")}<p class="sheet-foot">Scripture quotations are from the New American Standard Bible (1995).</p></article>`;
    } else {
      body = `<ol class="toc">${notes.map((n) => {
        const kind = kindOf(n);
        return `<li><a href="#/note/${n.id}"><div class="t">${kind ? `<span class="kind">${kind}</span>` : ""}${esc(n.title || n.passage || "Untitled")}</div>
          ${n.passage && n.passage !== n.title ? `<div class="m"><span class="on">${esc(n.passage)}</span></div>` : ""}<div class="s">${esc(snippetShort(n))}</div></a></li>`;
      }).join("")}</ol>`;
    }
    $app.innerHTML = head + body;
    const pr = document.getElementById("print");
    if (pr) pr.onclick = () => { if (!sheetMode) location.hash = studyHref(name); setTimeout(() => window.print(), sheetMode ? 0 : 900); };
  }
  const snippetShort = (n) => { const t = String(n.body || "").split(/\r?\n/).filter((l) => l.trim() && !/^\s*#/.test(l)).join(" ").replace(/\*\*?|^[-*>]\s+/g, "").replace(/\s+/g, " ").trim(); return t.length > 90 ? t.slice(0, 90).replace(/\s+\S*$/, "") + "..." : t; };

  async function viewBookNotes(book) {
    const d = await api(`/book/${book}/notes`);
    chrome("notes", { left: backBtn("#/notes"), mid: esc(d.name), right: newBtn(d.name) });
    const filed = d.notes.filter((n) => n.at.main), mentioned = d.notes.filter((n) => !n.at.main);
    const at = (n) => (n.at.vs ? `${n.at.ch}:${n.at.vs}${n.at.ve && n.at.ve !== n.at.vs ? "-" + (n.at.ve >= 200 ? "ff" : n.at.ve) : ""}` : `Chapter ${n.at.ch}`);
    let html = "", cur = 0;
    for (const n of filed) {
      if (n.at.ch !== cur) { html += `${cur ? "</div>" : ""}<div class="group-h"><b>Chapter ${n.at.ch}</b><a href="#/read/${book}/${n.at.ch}">Read</a></div><div class="list">`; cur = n.at.ch; }
      html += noteItem(n, "", at(n));
    }
    if (cur) html += "</div>";
    $app.innerHTML = `<div class="row between"><h1>${esc(d.name)}</h1><a class="btn" href="#/read/${book}/1">${icon("book")}Read</a></div>
      <p class="muted small">${plural(filed.length, "note")} filed here${mentioned.length ? `, ${mentioned.length} more that mention ${esc(d.name)}` : ""}. In Bible order.</p>
      ${html || `<div class="empty">No notes filed under ${esc(d.name)} yet.</div>`}
      ${mentioned.length ? `<h2>Mentioned in other notes</h2><div class="list">${mentioned.map((n) => noteItem(n, "", at(n))).join("")}</div>` : ""}`;
  }

  // ---------- books and the passage picker ----------
  function bookListHtml(cur) {
    const counts = (META && META.counts) || {};
    const row = (b, i) => `<div class="bk-row"><button data-book="${i + 1}" class="${i + 1 === cur ? "cur" : ""}"><span>${esc(b[0])}</span>${counts[i + 1] ? `<span class="nc">${counts[i + 1]}</span>` : ""}</button></div>`;
    const books = Refs.BOOKS;
    return `<div class="testament-h">Old Testament</div><div class="bk-list">${books.slice(0, 39).map(row).join("")}</div>
      <div class="testament-h" style="margin-top:20px">New Testament</div><div class="bk-list">${books.slice(39).map((b, i) => row(b, i + 39)).join("")}</div>`;
  }
  async function chapterGridHtml(book, cur) {
    const d = await cached(`/book/${book}`).catch(() => ({ chapters: Refs.chapters(book), counts: {} }));
    let g = "";
    for (let c = 1; c <= d.chapters; c++) g += `<a class="${c === cur ? "cur" : ""} ${d.counts[c] ? "has" : ""}" href="#/read/${book}/${c}">${c}</a>`;
    return `<div class="ch-grid">${g}</div>`;
  }
  async function openPicker(curBook, curCh) {
    await meta().catch(() => {});
    const $p = openPanel(panelHead("Go to") + `<div class="pb"><form id="goto" class="searchbar" style="margin-top:4px">${icon("search", "sm")}<input type="search" id="gotoq" placeholder="Type a reference: Rom 8, Jn 3:16" autocomplete="off" enterkeyhint="go"></form><div id="pk"></div></div>`);
    const $pk = $p.querySelector("#pk");
    const showBooks = () => {
      $pk.innerHTML = bookListHtml(curBook);
      $pk.querySelectorAll("[data-book]").forEach((b) => (b.onclick = () => showBook(+b.dataset.book)));
      const c = $pk.querySelector(".cur");
      if (c) c.scrollIntoView({ block: "center" });
    };
    const showBook = async (b) => {
      $pk.innerHTML = `<div class="open-ch"><div class="t"><span>${esc(Refs.name(b))}</span><button class="btn ghost" id="allb">All books</button></div>${await chapterGridHtml(b, b === curBook ? curCh : 0)}</div>
        <p class="small"><a href="#/notes/book/${b}">Notes in ${esc(Refs.name(b))}</a></p>`;
      $pk.querySelector("#allb").onclick = showBooks;
    };
    $p.querySelector("#goto").onsubmit = (e) => {
      e.preventDefault();
      const v = $p.querySelector("#gotoq").value.trim();
      const r = Refs.extract(v)[0] || Refs.parse(v);
      if (r && r.book && r.ch) location.hash = `#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}`;
      else if (r && r.book) showBook(r.book);
      else toast("Not a reference I know");
    };
    if (curBook) showBook(curBook); else showBooks();
  }
  async function viewBooks() {
    chrome("read", { mid: "Books" });
    await meta();
    $app.innerHTML = `<div class="row between"><h1>Books</h1><a class="btn" href="#/library">${icon("layers")}Commentaries</a></div>${bookListHtml(0)}`;
    $app.querySelectorAll("[data-book]").forEach((b) => (b.onclick = () => { location.hash = "#/book/" + b.dataset.book; }));
  }
  async function viewBook(book) {
    chrome("read", { left: backBtn("#/books"), mid: esc(Refs.name(book)) });
    $app.innerHTML = `<h1>${esc(Refs.name(book))}</h1>${await chapterGridHtml(book, 0)}
      <p class="small"><a href="#/notes/book/${book}">Your notes in ${esc(Refs.name(book))}</a></p>`;
  }

  // ---------- settings ----------
  function openSettings() {
    const sizes = [0.96, 1.04, 1.14, 1.26, 1.4];
    const draw = () => {
      const $p = openPanel(panelHead("Reading") + `<div class="pb">
        <p class="preview">In the beginning was the Word, and the Word was with God, and the Word was God.</p>
        <div class="set-row"><span>Text size</span><div class="sizes"><button data-sz="-1" style="font-size:0.9rem">A</button><button data-sz="1" style="font-size:1.25rem">A</button></div></div>
        <div class="set-row"><span>Theme</span><div class="themes">${[["auto", "linear-gradient(135deg,#fbf8f2 50%,#121417 50%)"], ["paper", "#fbf8f2"], ["sepia", "#f3ead7"], ["night", "#121417"]].map(([t, bg]) => `<button data-th="${t}" class="${SET.theme === t ? "on" : ""}" style="background:${bg}" aria-label="${t}" title="${t === "auto" ? "Match the phone" : t}"></button>`).join("")}</div></div>
        <div class="set-row"><span>Show my notes under verses</span><input type="checkbox" id="inl" ${SET.inline ? "checked" : ""} style="width:22px;height:22px"></div>
        <p class="faint small">A small gold mark by a verse number means a note starts there. Tap a word for its Greek or Hebrew; tap a verse number for notes and commentary.</p></div>`, { short: true });
      $p.querySelectorAll("[data-sz]").forEach((b) => (b.onclick = () => {
        const i = Math.max(0, Math.min(sizes.length - 1, sizes.findIndex((s) => s >= SET.size - 0.001) + +b.dataset.sz));
        SET.size = sizes[i]; applySettings();
      }));
      $p.querySelectorAll("[data-th]").forEach((b) => (b.onclick = () => { SET.theme = b.dataset.th; applySettings(); draw(); }));
      $p.querySelector("#inl").onchange = (e) => { SET.inline = e.target.checked; applySettings(); if (RD && /^#\/read\//.test(location.hash)) redrawRead(); };
    };
    draw();
  }

  // ---------- reading ----------
  const WORD_RE = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu;
  function wordsHtml(text) {
    let out = "", last = 0;
    const brk = (s) => esc(s).replace(/\n/g, "<br>");
    for (const m of text.matchAll(WORD_RE)) { out += brk(text.slice(last, m.index)) + `<span class="w">${esc(m[0])}</span>`; last = m.index + m[0].length; }
    return out + brk(text.slice(last));
  }
  function noteMini(n, on) {
    return `<a class="note-mini" href="#/note/${n.id}"><span class="on">${esc(on)}</span><b>${esc(n.title || n.passage || "Note")}</b>${n.snippet ? `<span class="sn">${esc(n.snippet)}</span>` : ""}</a>`;
  }
  function scriptureHtml(rd, focus) {
    const notesById = Object.fromEntries(rd.notes.map((n) => [n.id, n]));
    const byV = rd.byVerse || {}, fgC = rd.fgCounts || {};
    const inline = SET.inline;
    // Studies that cover this chapter come first; their whole-chapter notes are reached through them.
    const studies = new Map();
    for (const n of rd.notes) if (n.study && n.main) studies.set(n.study, (studies.get(n.study) || 0) + 1);
    const whole = (byV[0] || []).map((id) => notesById[id]).filter((n) => n && !n.study);
    const shown = new Set((byV[0] || []));
    let html = studies.size ? `<div class="ch-studies">${[...studies].map(([name, k]) => `<a href="${studyHref(name)}">${icon("layers", "sm")}<span><b>${esc(name)}</b><span class="faint">${plural(k, "note")} filed here</span></span>${icon("right", "sm")}</a>`).join("")}</div>` : "";
    if (whole.length) html += `<div class="inline-notes">${whole.map((n) => noteMini(n, "Whole chapter")).join("")}</div>`;
    if (!load("bn-tip", false)) html += `<div class="tip" id="tip"><span>Tap any word for the ${isHeb(rd.book) ? "Hebrew" : "Greek"}. Tap a verse number for your notes, commentary and cross-references.</span><button class="linkish" id="tipx">Got it</button></div>`;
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
      const starts = ids.filter((id) => !shown.has(id)); // notes whose passage begins here get the count
      // A small mark sits by the verse number where a note begins (not on every verse a long note covers).
      const marks = (starts.length ? `<span class="nm" title="${plural(starts.length, "note")} start here">${icon("note", "xs")}${starts.length > 1 ? starts.length : ""}</span>` : "")
        + (f ? `<span class="nm fg" title="Field Guide pages">${icon("guide", "xs")}${f > 1 ? f : ""}</span>` : "");
      para.push(`<span class="bv${ids.length ? " in-note" : ""}${v === focus ? " focus" : ""}" id="v${v}" data-v="${v}"><sup class="bvn${marks ? " has" : ""}">${v}${marks}</sup>${wordsHtml(it[2])}</span>`);
      for (const id of starts) { shown.add(id); pending.push(noteMini(notesById[id], `${rd.ch}:${v}`)); }
    }
    flush();
    return `<div class="scripture" id="scripture">${html}</div>`;
  }
  function redrawRead() {
    const el = document.getElementById("scripture");
    if (!el || !RD) return;
    el.outerHTML = scriptureHtml(RD, 0);
    bindScripture();
  }
  function bindScripture() {
    const sc = document.getElementById("scripture");
    if (!sc) return;
    sc.onclick = (e) => {
      if (String(window.getSelection ? getSelection() : "").trim().length > 1) return; // selecting text, not tapping
      const bv = e.target.closest(".bv");
      if (!bv) return;
      const v = +bv.dataset.v;
      const w = e.target.closest(".w");
      if (w && RD.words) return openWord(RD.book, RD.ch, v, { i: [...bv.querySelectorAll(".w")].indexOf(w) });
      openVerse(RD.book, RD.ch, v);
    };
    const tx = document.getElementById("tipx");
    if (tx) tx.onclick = (e) => { e.stopPropagation(); save("bn-tip", true); document.getElementById("tip").remove(); };
  }

  // Original-language data for a chapter, fetched once.
  const langChapter = (b, c) => cached(`/lang/${b}/${c}`).catch(() => null);
  const isHeb = (b) => b <= 39;
  const heb = (w) => String(w || "").replace(/\//g, "");
  const ogForm = (b, w) => (isHeb(b) ? heb(w) : w);
  // Glosses mark Hebrew prefixes with "/" ("in/ beginning") and the object marker as "<obj.>".
  const gloss = (g) => String(g || "").replace(/<\.?obj\.?>/g, "[obj]").replace(/\s*\/\s*/g, " ").replace(/\s+/g, " ").trim();
  // Grammar code expansion -> short readable parsing: "Verb, aorist, active, imperative, 2nd person, plural".
  function parsing(text) {
    if (!text) return "";
    return text.replace(/\([^)]*\)/g, "").split(/\s*;\s*/).map((p) => p.split("=")[1] || "").map((x) => x.trim())
      .filter((x) => x && !/^(Common|Absolute|Normal)$/i.test(x))
      .map((x, i) => (i === 0 ? x : x.toLowerCase())).map((x) => x.replace(/^(\d)(st|nd|rd|th)?$/, "$1$2 person").replace(/^(first|second|third)$/, "$1 person"))
      .join(", ");
  }
  function lexHtml(t) { // lexicon text keeps only <b> and <i>
    return esc(t || "").replace(/&lt;(\/?)(b|i)&gt;/g, "<$1$2>").split(/\n+/).map((p) => `<p>${p}</p>`).join("");
  }

  async function viewChapter(book, ch, params) {
    const mode = params.get("tab") || "read";
    const focus = +params.get("v") || 0;
    const name = Refs.name(book);
    const label = `${name} ${ch}`;
    chrome("read", {
      read: mode === "read", left: `<a class="icon-btn" href="#/books" aria-label="Books">${icon("grid")}</a>`,
      mid: `<button class="ref-btn" data-act="picker"><span>${esc(label)}</span>${icon("down")}</button>`,
      right: `<button class="icon-btn aa" data-act="settings" aria-label="Reading settings">Aa</button>${newBtn(label)}`,
    });
    const [rd, d, com, lang] = await Promise.all([
      api(`/read/${book}/${ch}`),
      mode === "notes" ? api(`/chapter/${book}/${ch}`) : null,
      mode === "commentary" ? api(`/commentary/${book}/${ch}`) : null,
      mode === "study" ? langChapter(book, ch) : null,
    ]);
    RD = { ...rd, book, ch, name };
    save("bn-last", { book, ch, label });
    const chapters = Refs.chapters(book);
    const prev = ch > 1 ? [book, ch - 1] : book > 1 ? [book - 1, Refs.chapters(book - 1)] : null;
    const next = ch < chapters ? [book, ch + 1] : book < 66 ? [book + 1, 1] : null;
    const href = (p) => `#/read/${p[0]}/${p[1]}${mode !== "read" ? "?tab=" + mode : ""}`;
    const nNotes = rd.notes.length, nFg = rd.fieldGuide.length;
    const modes = [["read", "Text"], ["study", isHeb(book) ? "Hebrew" : "Greek"], ["commentary", "Commentary"], ["notes", "Notes", nNotes + nFg]];
    let body = "";
    if (mode === "read") body = scriptureHtml(rd, focus) + `<p class="attr">Text: ${esc(rd.translation.name)} (public domain), shown until NASB 1995 permission comes through. <a href="${gateway(label)}" target="_blank" rel="noopener">Read ${esc(label)} in the NASB 1995</a>. Word links from the BSB translation tables (public domain).</p>`;
    else if (mode === "commentary") {
      const list = com.commentaries;
      if (!list.length) body = `<div class="empty">No commentary on ${esc(label)} yet. <a href="#/library">Open the library</a> to import some.</div>`;
      else {
        const pick = params.get("c") || "";
        const shown = pick ? list.filter((c) => c.slug === pick) : list;
        body = `<div class="chips"><a class="chip ${pick ? "" : "on"}" href="#/read/${book}/${ch}?tab=commentary">All</a>${list.map((c) => `<a class="chip ${c.slug === pick ? "on" : ""}" href="#/read/${book}/${ch}?tab=commentary&c=${c.slug}">${esc(c.short || c.title)}</a>`).join("")}</div>`
          + comGroups(shown, { openAll: !!pick || list.length === 1, openFirst: true }) + `<p class="attr"><a href="#/library">Commentary library</a></p>`;
      }
    } else if (mode === "notes") {
      let group, h = "";
      for (const n of d.notes) {
        const g = n.first_verse == null ? "Whole chapter" : `Verse ${n.first_verse}`;
        if (g !== group) { h += `${group ? "</div>" : ""}<div class="group-h"><b>${esc(g)}</b></div><div class="list">`; group = g; }
        h += noteItem(n);
      }
      if (group) h += "</div>";
      body = (h || `<div class="empty">No notes on ${esc(label)} yet. Tap a verse while reading to add one.</div>`) + fgList(rd.fieldGuide);
    } else {
      const rtl = lang && lang.lang === "hebrew";
      body = !lang ? `<div class="empty">Original text isn't available for this chapter.</div>` : lang.verses.map((vv) => `<div class="il-verse" id="v${vv.v}">
          <button class="vn" data-v="${vv.v}">${vv.v === 0 ? "Title" : vv.v}${(rd.byVerse[vv.v] || []).length ? `<span class="mk note">${rd.byVerse[vv.v].length}</span>` : ""}</button>
          <div class="il-words ${rtl ? "rtl" : ""}">${vv.words.map((w, i) => `<button class="wd" data-v="${vv.v}" data-w="${i}"><span class="og ${rtl ? "he" : ""}">${esc(ogForm(book, w.w))}</span><span class="gl">${esc(gloss(w.gloss))}</span></button>`).join("")}</div></div>`).join("")
        + `<p class="attr">${rtl ? "Hebrew: Leningrad Codex" : "Greek: NA27/28 text"}, word by word with English glosses. Data from STEPBible.org (Tyndale House, Cambridge), CC BY 4.0.</p>`;
    }
    $app.innerHTML = `
      <div class="ch-head"><div class="bk">${esc(name)}</div><div class="cn">${ch}</div>
        <div class="ch-meta">${nNotes ? `<span><b>${nNotes}</b> ${nNotes === 1 ? "note" : "notes"}</span>` : ""}${nFg ? `<span class="fgc"><b>${nFg}</b> Field Guide</span>` : ""}<a href="${gateway(label)}" target="_blank" rel="noopener" title="The text here is the BSB. This opens the NASB 1995 on Bible Gateway.">BSB<span class="faint"> / NASB</span>${icon("ext", "xs")}</a></div></div>
      <div class="uline" style="justify-content:center">${modes.map(([k, l, n]) => `<a class="${k === mode ? "on" : ""}" href="#/read/${book}/${ch}${k === "read" ? "" : "?tab=" + k}">${l}${n ? `<span class="n">${n}</span>` : ""}</a>`).join("")}</div>
      ${body}
      <div class="pager">${prev ? `<a href="${href(prev)}"><span>Previous</span>${esc(Refs.name(prev[0]))} ${prev[1]}</a>` : ""}${next ? `<a class="n" href="${href(next)}"><span>Next</span>${esc(Refs.name(next[0]))} ${next[1]}</a>` : ""}</div>
      ${prev ? `<a class="edge-nav p" href="${href(prev)}" aria-label="Previous chapter">${icon("left")}</a>` : ""}${next ? `<a class="edge-nav n" href="${href(next)}" aria-label="Next chapter">${icon("right")}</a>` : ""}`;
    if (mode === "read") bindScripture();
    if (mode === "commentary") {
      bindMore($app);
      if (focus) { const el = [...$app.querySelectorAll(".com[open] .com-entry[data-vs]")].find((x) => +x.dataset.vs <= focus && +x.dataset.ve >= focus); if (el) setTimeout(() => el.scrollIntoView({ block: "start" }), 50); }
    }
    if (mode === "study") {
      $app.querySelectorAll(".wd").forEach((b) => (b.onclick = () => openWord(book, ch, +b.dataset.v, { w: +b.dataset.w })));
      $app.querySelectorAll(".il-verse .vn").forEach((b) => (b.onclick = () => openVerse(book, ch, +b.dataset.v)));
    }
    if (focus && mode !== "commentary") {
      const el = document.getElementById("v" + focus);
      if (el) setTimeout(() => { el.scrollIntoView({ block: "center" }); if (mode === "read" && params.get("open") !== "0") openVerse(book, ch, focus); }, 60);
    }
    // Swipe left or right on the page for the next or previous chapter.
    let t0 = null;
    $app.ontouchstart = (e) => { t0 = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; };
    $app.ontouchend = (e) => {
      if (!t0) return;
      const dx = e.changedTouches[0].clientX - t0.x, dy = e.changedTouches[0].clientY - t0.y;
      if (Math.abs(dx) > 80 && Math.abs(dy) < 45 && Date.now() - t0.t < 600 && String(getSelection()).length === 0) {
        const to = dx < 0 ? next : prev;
        if (to) location.hash = href(to);
      }
      t0 = null;
    };
  }

  // ---------- word study: tap an English word, see the Greek or Hebrew behind it ----------
  async function openWord(book, ch, v, at) {
    const label = `${Refs.name(book)} ${ch}:${v}`;
    const bv = document.getElementById("v" + v);
    const ws = bv && bv.classList.contains("bv") ? [...bv.querySelectorAll(".w")] : [];
    const entries = (RD && RD.book === book && RD.ch === ch && RD.words && RD.words.verses[v]) || [];
    let hits;
    if (at.i != null) hits = entries.filter((e) => e[0] <= at.i && at.i <= e[1]);
    else hits = entries.filter((e) => e[3] === at.w);
    document.querySelectorAll(".w.hit,.wd.hit").forEach((x) => x.classList.remove("hit"));
    let s = at.i, e = at.i;
    if (hits.length) { s = Math.min(...hits.map((h) => h[0])); e = Math.max(...hits.map((h) => h[1])); }
    if (s != null) for (let k = s; k <= e; k++) if (ws[k]) ws[k].classList.add("hit");
    const english = s != null && ws.length ? ws.slice(s, e + 1).map((x) => x.textContent).join(" ") : "";
    const $p = openPanel(panelHead(`<span class="eyebrow">${esc(label)}</span>`) + `<div class="pb" id="wbody"><p class="muted small">Loading...</p></div>`,
      { short: true, onClose: () => document.querySelectorAll(".w.hit").forEach((x) => x.classList.remove("hit")) });
    const L = await langChapter(book, ch);
    const verse = L && L.verses.find((x) => x.v === v);
    const words = verse ? verse.words : [];
    const rtl = isHeb(book);
    if (at.w != null && !hits.length && words[at.w]) hits = [[null, null, words[at.w].strong, at.w]];
    const card = (h) => {
      const w = h[3] != null ? words[h[3]] : null;
      const lx = (L && L.lex[h[2]]) || {};
      const form = w ? ogForm(book, w.w) : lx.lemma || "";
      return `<div class="wordcard" data-strong="${esc(h[2])}">
        <div class="wh"><span class="og big ${rtl ? "he" : ""}">${esc(form)}</span><span class="tl">${esc(w ? w.tr : lx.translit || "")}</span></div>
        <div class="gl">${esc(w ? gloss(w.gloss) : lx.gloss || "")}</div>
        <dl class="kv-grid">
          ${w && w.code ? `<dt>Form</dt><dd>${esc(parsing(L.morph[w.code]) || w.code)}</dd>` : ""}
          <dt>Dictionary</dt><dd><span class="og ${rtl ? "he" : ""}" style="font-size:1.05rem">${esc(lx.lemma || (w && w.lemma) || "")}</span> ${esc(lx.translit || "")}${lx.gloss ? `, "${esc(lx.gloss)}"` : ""} <span class="faint tiny">${esc(h[2])}</span></dd>
          ${lx.uses ? `<dt>Used</dt><dd>${plural(lx.uses, "verse")} in the ${rtl ? "Old" : "New"} Testament</dd>` : ""}
        </dl>
        <div class="lexdef"><p class="faint">Loading definition...</p></div>
        <div class="row" style="margin-top:6px"><button class="linkish small" data-more>Full definition</button><span class="dot"></span><a class="small" href="#/word/${esc(h[2])}" style="font-weight:600">Every verse that uses it</a></div>
      </div>`;
    };
    // One card per distinct original word ("shall not perish" is two Greek words).
    const uniq = hits.filter((h, i) => hits.findIndex((x) => x[2] === h[2] && x[3] === h[3]) === i);
    const strip = words.length ? `<div class="strip-h">${isHeb(book) ? "Hebrew" : "Greek"} of the whole verse</div><div class="strip ${rtl ? "rtl" : ""}">${words.map((w, i) => `<button class="wd ${uniq.some((h) => h[3] === i) ? "hit" : ""}" data-w="${i}"><span class="og ${rtl ? "he" : ""}">${esc(ogForm(book, w.w))}</span><span class="gl">${esc(gloss(w.gloss))}</span></button>`).join("")}</div>` : "";
    const $b = $p.querySelector("#wbody");
    if (!$b) return;
    $b.innerHTML = (english ? `<div class="wordcard eng" style="margin-bottom:6px">English: <b>"${esc(english)}"</b></div>` : "")
      + (uniq.length ? uniq.map(card).join("")
        : `<p class="muted">${english ? `No single ${isHeb(book) ? "Hebrew" : "Greek"} word stands behind "${esc(english)}" here. English adds it to read naturally.` : "No word data for this verse."} Pick a word below.</p>`)
      + strip
      + `<div class="row" style="margin-top:16px"><button class="btn" id="vstudy">${icon("layers")}Verse study</button><a class="btn" href="#/new?${qs({ passage: label })}">${icon("plus")}Note</a></div>`;
    $b.querySelector("#vstudy").onclick = () => openVerse(book, ch, v);
    $b.querySelectorAll(".strip .wd").forEach((x) => (x.onclick = () => openWord(book, ch, v, { w: +x.dataset.w })));
    const hitStrip = $b.querySelector(".strip .wd.hit");
    if (hitStrip) hitStrip.scrollIntoView({ inline: "center", block: "nearest" });
    $b.querySelectorAll(".wordcard[data-strong]").forEach(async (c) => {
      const def = c.querySelector(".lexdef");
      c.querySelector("[data-more]").onclick = (ev) => { def.classList.toggle("open"); ev.target.textContent = def.classList.contains("open") ? "Less" : "Full definition"; };
      try { const x = await cached("/word/" + c.dataset.strong); def.innerHTML = lexHtml(x.definition) || '<p class="faint">No definition.</p>'; }
      catch (err) { def.innerHTML = '<p class="faint">No definition available.</p>'; }
    });
  }

  // ---------- verse study panel ----------
  async function openVerse(book, ch, v, tab) {
    const name = Refs.name(book);
    const label = v ? `${name} ${ch}:${v}` : `${name} ${ch}`;
    document.querySelectorAll(".bv.sel").forEach((x) => x.classList.remove("sel"));
    const bv = document.querySelector(`.bv[data-v="${v}"]`);
    if (bv) bv.classList.add("sel");
    const nNotes = RD && RD.book === book && RD.ch === ch ? (RD.byVerse[v] || []).length : 0;
    tab = tab || "notes";
    const T = [["notes", "Notes", nNotes || ""], ["commentary", "Commentary"], ["compare", "Compare"], ["xref", "Cross-refs"], ["orig", isHeb(book) ? "Hebrew" : "Greek"]];
    const $p = openPanel(panelHead(esc(label), `<a class="icon-btn" title="NASB 1995 on Bible Gateway" target="_blank" rel="noopener" href="${gateway(label)}">${icon("ext")}</a>`)
      + `<div class="uline" id="vtabs">${T.map(([k, l, n]) => `<button data-t="${k}" class="${k === tab ? "on" : ""}">${l}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div><div class="pb" id="vbody"></div>`,
      { onClose: () => document.querySelectorAll(".bv.sel").forEach((x) => x.classList.remove("sel")) });
    const $b = $p.querySelector("#vbody");
    const textP = v ? cached(`/text/${book}/${ch}?v=${v}`).catch(() => null) : Promise.resolve(null);
    const comP = v ? cached(`/commentary/${book}/${ch}?v=${v}`).then((cv) => {
      const all = cv.commentaries.map((c) => ({ ...c, entries: c.entries.filter((e) => e.vs != null) })).filter((c) => c.entries.length);
      return { tsk: all.find((c) => c.slug === "tsk"), list: all.filter((c) => c.slug !== "tsk") };
    }).catch(() => ({ tsk: null, list: [] })) : Promise.resolve({ tsk: null, list: [] });
    const verseText = async () => { const t = await textP; return t && t.text ? `<p class="pv">${esc(t.text)}<span class="tr">${esc(t.translation || "BSB")}</span></p>` : ""; };
    let cur = tab;
    const show = async (t, opts = {}) => {
      cur = t;
      $p.querySelectorAll("#vtabs [data-t]").forEach((x) => x.classList.toggle("on", x.dataset.t === t));
      $b.innerHTML = `<p class="faint small">Loading...</p>`;
      const html = await TABS[t](opts);
      if (cur !== t || !document.body.contains($b)) return;
      $b.innerHTML = (await verseText()) + html;
      $b.scrollTop = 0;
      BIND[t] && BIND[t](opts);
    };
    const TABS = {
      notes: async () => {
        const [data, fgv] = await Promise.all([
          api("/notes?" + qs({ q: label }), { any: true }).catch(() => ({ notes: [] })),
          api(`/fg/passage/${book}/${ch}${v ? "?v=" + v : ""}`, { any: true }).catch(() => ({ pages: [] })),
        ]);
        return `<form id="quick" class="quick"><textarea id="quicktext" rows="2" placeholder="Write a note on ${esc(label)}"></textarea>
            <div class="row"><button class="btn primary" id="quicksave">Save note</button><a class="btn" href="#/new?${qs({ passage: label })}">Full editor</a></div></form>`
          + (data.notes.length ? `<h2>Your notes</h2><div class="list">${data.notes.map((n) => noteItem(n)).join("")}</div>` : "")
          + fgList(fgv.pages, "In your Field Guide");
      },
      commentary: async (o) => {
        const { list } = await comP;
        if (!list.length) return `<div class="empty">No commentary on this verse yet. <a href="#/library">Import some</a>.</div>`;
        return list.map((c, i) => `<details class="com" ${(o.open ? c.slug === o.open : i === 0) ? "open" : ""} data-slug="${esc(c.slug)}">
            <summary><span><span class="nm">${esc(c.short || c.title)}</span><span class="tg">${esc([c.author, c.tradition].filter(Boolean).join(", "))}</span></span></summary>
            ${c.entries.map((e) => comEntry(e)).join("")}</details>`).join("");
      },
      compare: async () => {
        const { list } = await comP;
        if (!list.length) return `<div class="empty">No commentary on this verse yet. <a href="#/library">Import some</a>.</div>`;
        return `<div id="cmpai"></div><h2>Side by side</h2><div class="lens">${list.map((c) => `<div class="ln"><div class="hd"><span class="nm">${esc(c.short || c.title)}</span><span class="tg">${esc(c.tradition || "")}</span></div>
            <div class="ex">${esc(excerpt(c.entries))}</div><div class="rd"><button class="linkish" data-open="${esc(c.slug)}">Read all</button></div></div>`).join("")}</div>`;
      },
      xref: async () => {
        const { tsk } = await comP;
        return tsk ? `<div class="xrefs">${tsk.entries.map((e) => xrefHtml(e.body, book)).join("")}</div><p class="attr">Treasury of Scripture Knowledge (public domain).</p>`
          : `<div class="empty">No cross-references yet. Import the Treasury of Scripture Knowledge from the <a href="#/library">library</a>.</div>`;
      },
      orig: async () => {
        const L = await langChapter(book, ch);
        const verse = L && L.verses.find((x) => x.v === v);
        if (!verse) return `<div class="empty">No original text for this verse.</div>`;
        const rtl = isHeb(book);
        return `<div class="il-words ${rtl ? "rtl" : ""}" style="margin-top:6px">${verse.words.map((w, i) => `<button class="wd" data-w="${i}"><span class="og ${rtl ? "he" : ""}">${esc(ogForm(book, w.w))}</span><span class="gl">${esc(gloss(w.gloss))}</span></button>`).join("")}</div>
          <p class="faint small" style="margin-top:12px">Tap a word for its meaning and form.</p>`;
      },
    };
    const BIND = {
      notes: () => {
        const f = $b.querySelector("#quick");
        f.onsubmit = async (e) => {
          e.preventDefault();
          const body = $b.querySelector("#quicktext").value.trim(), btn = $b.querySelector("#quicksave");
          if (!body || btn.disabled) return;
          btn.disabled = true;
          try {
            await api("/notes", { method: "POST", body: { passage: label, title: "", body, source: "Personal study", tags: "" } });
            META = null; cache.clear(); toast("Saved"); closePanel();
            if (RD && RD.book === book && RD.ch === ch) route();
          } catch (err) { btn.disabled = false; if (err.message !== "signed out") toast("Not saved: " + err.message); }
        };
      },
      commentary: () => bindMore($b),
      compare: () => {
        $b.querySelectorAll("[data-open]").forEach((x) => (x.onclick = () => show("commentary", { open: x.dataset.open })));
        loadCompare($b.querySelector("#cmpai"), book, ch, v);
      },
      orig: () => $b.querySelectorAll(".wd").forEach((x) => (x.onclick = () => openWord(book, ch, v, { w: +x.dataset.w }))),
    };
    $p.querySelectorAll("#vtabs [data-t]").forEach((x) => (x.onclick = () => show(x.dataset.t)));
    show(tab);
  }

  // The first few sentences of a commentary's remarks on a verse.
  function excerpt(entries) {
    const t = entries.map((e) => e.body).join(" ").replace(/\s+/g, " ").trim();
    if (t.length <= 420) return t;
    const cut = t.slice(0, 420), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
    return (end > 200 ? cut.slice(0, end + 1) : cut) + " ...";
  }

  async function loadCompare(el, book, ch, v) {
    if (!el) return;
    let d;
    try { d = await api(`/compare/${book}/${ch}/${v}`, { any: true }); } catch (e) { return; }
    const draw = (r, stale) => {
      const li = (x) => `<li>${esc(x)}</li>`;
      el.innerHTML = `<div class="cmp-ai"><div class="eyebrow">How they compare</div><p class="sum">${esc(r.summary)}</p>
        ${r.agree && r.agree.length ? `<h4>Where they agree</h4><ul>${r.agree.map(li).join("")}</ul>` : ""}
        <h4>Where they differ</h4>${r.differ && r.differ.length ? r.differ.map((x) => `<div class="q">${esc(x.question)}</div><ul>${x.views.map((w) => `<li><span class="who">${esc(w.who)}:</span> ${esc(w.view)}</li>`).join("")}</ul>`).join("") : `<p class="small">No real disagreement on this verse.</p>`}
        ${r.distinctive && r.distinctive.length ? `<h4>What each adds</h4><ul>${r.distinctive.map((x) => `<li><span class="who">${esc(x.who)}:</span> ${esc(x.point)}</li>`).join("")}</ul>` : ""}
        <div class="fine">Summarized by Claude from the commentaries below. Read them before relying on it.${stale && d.enabled ? ' <button class="linkish" id="cmpre">Your commentaries changed: redo it</button>' : ""}</div></div>`;
      const re = el.querySelector("#cmpre");
      if (re) re.onclick = run;
    };
    const run = async () => {
      el.innerHTML = `<div class="cmp-ai"><div class="eyebrow">How they compare</div><p class="small muted">Reading ${plural(d.commentaries, "commentary", "commentaries")}. This takes about half a minute...</p></div>`;
      try { const r = await api(`/compare/${book}/${ch}/${v}`, { method: "POST" }); if (document.body.contains(el)) draw(r.result, false); }
      catch (e) { if (document.body.contains(el)) el.innerHTML = `<div class="card warn small">${esc(e.message)}</div>`; }
    };
    if (d.result) return draw(d.result, d.stale);
    if (d.commentaries < 2) { el.innerHTML = `<p class="faint small">Import a second commentary to compare them on this verse.</p>`; return; }
    if (!d.enabled) { el.innerHTML = `<p class="faint small">Below is what each commentary says. An automatic summary of where they agree and differ can be turned on by adding an Anthropic API key to Darash.</p>`; return; }
    el.innerHTML = `<div class="cmp-ai"><div class="eyebrow">How they compare</div><p class="small" style="margin:6px 0 10px">Get a short summary of where these ${d.commentaries} commentaries agree, where they differ, and what each one adds.</p><button class="btn primary" id="cmpgo">Compare them</button></div>`;
    el.querySelector("#cmpgo").onclick = run;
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

  // ---------- commentary ----------
  function comText(t) {
    const linkRef = (s) => Refs.linkify(s, (all, r) => `<a class="ref" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}">${all}</a>`);
    return String(t || "").split(/\n\s*\n|\n(?=[IVX]+\.\s|\d+\.\s)/).map((p) => p.trim()).filter(Boolean)
      .map((p) => `<p>${linkRef(esc(p)).replace(/\n/g, "<br>")}</p>`).join("");
  }
  const comRange = (e) => (e.vs == null ? "" : e.ve && e.ve !== e.vs ? `${e.chapter}:${e.vs}-${e.ve}` : `${e.chapter}:${e.vs}`);
  function comEntry(e, open) {
    const label = e.heading || (e.vs == null ? "On the chapter" : "Verse" + (e.ve && e.ve !== e.vs ? "s " : " ") + comRange(e));
    const long = e.body.length > 900;
    return `<div class="com-entry" ${e.vs != null ? `data-vs="${e.vs}" data-ve="${e.ve || e.vs}"` : ""}>
      <div class="com-range">${esc(label)}</div>
      <div class="com-body ${long && !open ? "clip" : ""}">${comText(e.body)}</div>
      ${long && !open ? `<button class="linkish more small">Read all</button>` : ""}</div>`;
  }
  function bindMore(root) {
    root.querySelectorAll(".more").forEach((b) => (b.onclick = () => { b.previousElementSibling.classList.remove("clip"); b.remove(); }));
  }
  function comGroups(list, opts = {}) {
    return list.map((c, i) => `<details class="com" ${opts.openAll || (opts.openFirst && i === 0) ? "open" : ""}>
      <summary><span><span class="nm">${esc(c.short || c.title)}</span><span class="tg">${esc([c.author, c.tradition].filter(Boolean).join(", "))}</span></span><span class="faint tiny">${plural(c.entries.length, "entry", "entries")}</span></summary>
      ${c.entries.map((e) => comEntry(e)).join("")}</details>`).join("");
  }

  async function viewLibrary() {
    chrome("search", { left: backBtn("#/"), mid: "Commentaries" });
    const d = await api("/library");
    const have = Object.fromEntries(d.commentaries.map((c) => [c.slug, c]));
    const job = d.job;
    const running = job && !job.finishedAt;
    const jobHtml = job ? `<div class="card ${job.error ? "warn" : "soft"}"><b>${running ? "Importing" : job.error ? "Import stopped" : "Imported"} ${esc(job.title)}</b>
      <div class="small muted">${job.done} of ${job.books || "?"} books${job.book && running ? " (now " + esc(job.book) + ")" : ""}, ${job.chapters} chapters, ${job.entries} entries${job.error ? ". " + esc(job.error) : ""}</div></div>` : "";
    const rows = d.catalog.map((c) => {
      const h = have[c.slug], inLib = h && h.entries;
      return `<div class="item"><div class="row between" style="flex-wrap:nowrap;align-items:flex-start"><div><div class="t">${esc(c.title)}</div>
        <div class="m">${dots([esc(c.author), esc(c.year), `<span class="k">${esc(c.tradition)}</span>`])}</div>
        <div class="m">${inLib ? `In your library: ${h.books} books, ${h.entries.toLocaleString()} entries` : "Not imported"}</div></div>
        <button class="btn ${inLib ? "" : "primary"}" data-imp="${esc(c.slug)}" ${running ? "disabled" : ""}>${inLib ? "Update" : "Import"}</button></div></div>`;
    }).join("");
    const own = d.commentaries.filter((c) => !d.catalog.some((x) => x.slug === c.slug));
    $app.innerHTML = `<h1>Commentaries</h1>
      <p class="muted small">Each verse's study panel shows what these say, side by side. Importing a whole-Bible commentary takes a few minutes; you can keep reading meanwhile.</p>
      ${jobHtml}<h2>Free commentaries</h2><div class="list">${rows}</div>
      <h2>Your own</h2>${own.length ? `<div class="list">${own.map((c) => `<div class="item"><div class="t">${esc(c.title)}</div><div class="m">${dots([esc(c.author), `${c.books} books, ${c.entries} entries`])}</div></div>`).join("")}</div>`
        : `<p class="muted small">Commentaries you own (MacArthur, Bible Knowledge Commentary and others) can be added from PDFs or photos. They stay private in your database.</p>`}
      <p class="attr">Free commentaries come from the Free Use Bible API (bible.helloao.org), which publishes public-domain and openly licensed works.</p>`;
    $app.querySelectorAll("[data-imp]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await api("/library/import/" + b.dataset.imp, { method: "POST" }); toast("Import started"); } catch (e) { toast(e.message); }
      cache.clear();
      viewLibrary();
    }));
    if (running) setTimeout(() => { if (location.hash === "#/library") viewLibrary(); }, 4000);
  }

  async function viewWord(strong) {
    chrome("read", { left: backBtn(readHref()), mid: "Word study" });
    const e = await api("/word/" + strong);
    const rtl = strong[0] === "H";
    let html = "", lastBook = 0;
    for (const [b, c, v] of e.refs) {
      if (b !== lastBook) { html += `${lastBook ? "</div>" : ""}<div class="group-h"><b>${esc(Refs.name(b))}</b></div><div class="chips">`; lastBook = b; }
      html += `<a class="chip ref" href="#/read/${b}/${c}?v=${v}">${c}:${v}</a>`;
    }
    if (lastBook) html += "</div>";
    $app.innerHTML = `<div class="wordcard" style="margin-top:14px"><div class="wh"><span class="og big ${rtl ? "he" : ""}">${esc(e.lemma)}</span><span class="tl">${esc(e.translit)}</span></div>
      <div class="gl">${esc(e.gloss)}</div><div class="faint small">${esc(e.strong)}, ${rtl ? "Hebrew" : "Greek"}</div></div>
      <div class="lexdef open" style="margin-top:14px">${lexHtml(e.definition)}</div>
      <h2>Used in ${plural(e.uses, "verse")}</h2>${html}
      <p class="attr">Lexicon and word data from STEPBible.org (Tyndale House, Cambridge), CC BY 4.0.</p>`;
  }

  // ---------- Field Guide (read-only; edited in the Evangelism repo) ----------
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
    return out.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*]+?)\*/g, "$1<i>$2</i>");
  }
  function fgMd(text, verses) {
    if (!text) return "";
    return `<div class="fg-body">${String(text).trim().split(/\n\s*\n/).map((block) => {
      const groups = [];
      for (const line of block.split("\n").map((l) => l.trim()).filter(Boolean)) {
        const type = /^- /.test(line) ? "ul" : /^\d+\. /.test(line) ? "ol" : "p";
        const last = groups[groups.length - 1];
        if (last && last.type === type) last.lines.push(line); else groups.push({ type, lines: [line] });
      }
      return groups.map((g) => g.type === "p" ? `<p>${g.lines.map((l) => fgInline(l, verses)).join("<br>")}</p>`
        : `<${g.type}>${g.lines.map((l) => `<li>${fgInline(l.replace(/^(- |\d+\. )/, ""), verses)}</li>`).join("")}</${g.type}>`).join("");
    }).join("")}</div>`;
  }
  const fgTitle = (p) => (p.section === "objections" ? `“${p.title}”` : p.title);
  function fgList(pages, heading) {
    if (!pages || !pages.length) return "";
    return `<h2>${esc(heading || "In your Field Guide")}</h2><div class="list">${pages.map((p) => `<a class="item" href="#/fg/${p.section}/${p.id}">
      <div class="t">${esc(fgTitle(p))}</div><div class="m">${dots([`<span class="k">${esc(FG_SECTION_LABEL[p.section] || "")}</span>`, esc(p.category || ""), p.refs && p.refs.length ? "Cites " + esc(p.refs.slice(0, 3).join(", ")) + (p.refs.length > 3 ? " ..." : "") : ""])}</div></a>`).join("")}</div>`;
  }
  function sayAsk(say, ask) {
    const list = (x) => (Array.isArray(x) ? x : x ? [x] : []);
    return list(say).map((s) => `<div class="say"><span class="lbl">Say</span>${fgInline(s)}</div>`).join("")
      + list(ask).map((s) => `<div class="ask"><span class="lbl">Ask</span>${fgInline(s)}</div>`).join("");
  }
  function bindVerseButtons(verses) {
    $app.querySelectorAll(".vref").forEach((b) => (b.onclick = () => {
      const ref = b.dataset.ref, v = verses[ref], r = Refs.extract(ref)[0];
      openPanel(panelHead(esc(ref)) + `<div class="pb">${v ? `<p class="pv">${esc(v.text)}<span class="tr">NASB 1995</span></p>` : `<p class="muted">Verse text not in the Field Guide.</p>`}
        <div class="row" style="margin-top:12px">${r ? `<a class="btn primary" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}">Study it</a>` : ""}
        <a class="btn" href="#/search?${qs({ q: ref })}">My notes on it</a></div></div>`, { short: true });
    }));
  }

  async function viewFG(params) {
    chrome("fg", { mid: "Field Guide" });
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
      if (c) body += `<h2>${esc(c)}</h2>`;
      body += `<div class="list">${items.map((i) => `<a class="item" href="#/fg/${sec.id}/${i.id}"><div class="t">${esc(sec.id === "objections" ? `“${i.title}”` : i.title)}</div>${i.summary ? `<div class="s">${fgInline(i.summary.replace(/\[\[|\]\]/g, ""))}</div>` : ""}</a>`).join("")}</div>`;
    }
    $app.innerHTML = `<h1>Field Guide</h1>
      <p class="muted small">Your evangelism guide, read-only here; changes made in the Field Guide show up within half an hour.${FG_SITE ? ` <a target="_blank" rel="noopener" href="${esc(FG_SITE)}">Open it</a>` : ""}</p>
      <div class="seg">${d.sections.map((s) => `<a class="${s.id === sec.id ? "on" : ""}" href="#/fg?s=${s.id}">${esc(s.title)}</a>`).join("")}</div>${body}`;
  }

  async function viewFGPage(secId, id, params) {
    chrome("fg", { left: backBtn("#/fg?s=" + secId) });
    const p = await api(`/fg/page/${secId}/${id}`);
    FG_SITE = p.site || "";
    const it = p.item, V = p.verses;
    const view = params.get("view") || "talk";
    let html = "";
    const chips = (refs) => (refs && refs.length ? `<div class="chips">${refs.map((r) => `<button class="vref${V[r] ? "" : " missing"}" data-ref="${esc(r)}">${esc(r)}</button>`).join("")}</div>` : "");
    const secs = (parts) => (parts || []).map((x, i) => `<section class="fg-sec">${x.heading ? `<h3>${p.item.numbered ? i + 1 + ". " : ""}${esc(x.heading)}</h3>` : ""}${sayAsk(x.say, x.ask)}${fgMd(x.body, V)}${chips((x.verses || []).filter((r) => !(x.body || "").includes(`[[${r}]]`)))}</section>`).join("");
    if (secId === "objections") {
      const toggle = it.talk || it.deep ? `<div class="seg"><a class="${view === "talk" ? "on" : ""}" href="#/fg/${secId}/${id}">Talk</a><a class="${view === "study" ? "on" : ""}" href="#/fg/${secId}/${id}?view=study">Study</a></div>` : "";
      html += `<div class="eyebrow">Answer${it.category ? " / " + esc(it.category) : ""}</div>
        <h1>${esc(it.topic || it.title)}</h1>${it.topic ? `<p class="they-say"><span class="lbl">They say</span>“${esc(it.title)}”</p>` : ""}${toggle}`;
      if (view === "talk") {
        html += sayAsk(it.oneLiner, it.askBack);
        if (it.tip) html += `<p class="muted small"><b>Before you answer:</b> ${fgInline(it.tip)}</p>`;
        html += `<section class="fg-sec"><h3>30-second answer</h3>${fgMd(it.short, V)}</section>`;
        if (it.talk) html += `<section class="fg-sec">${fgMd(it.talk, V)}</section>`;
      } else {
        if (it.lead) html += `<p class="lead">${fgInline(it.lead, V)}</p>`;
        const facts = [];
        if (it.alsoAsked && it.alsoAsked.length) facts.push(["Also asked", it.alsoAsked.map((a) => `“${esc(a)}”`).join("<br>")]);
        if (it.inBrief) facts.push(["In brief", fgInline(it.inBrief, V)]);
        if (facts.length) html += `<div class="card facts">${facts.map(([l, t]) => `<div class="fact"><span class="lbl">${l}</span><div>${t}</div></div>`).join("")}</div>`;
        html += `<section class="fg-sec">${fgMd(it.deep || it.short, V)}</section>`;
        if (it.otherViews && it.otherViews.length) html += `<section class="fg-sec"><h3>Other views</h3>${it.otherViews.map((o) => `<p><b>${esc(o.name)}:</b> ${fgInline(o.text, V)}</p>`).join("")}</section>`;
      }
    } else if (secId === "convictions") {
      html += `<div class="eyebrow">My Conviction${it.category ? " / " + esc(it.category) : ""}</div><h1>${esc(it.title)}</h1>
        ${it.summary ? `<p class="lead">${fgInline(it.summary, V)}</p>` : ""}${secs(it.parts)}`;
    } else if (secId === "paths") {
      html += `<div class="eyebrow">The Gospel</div><h1>${esc(it.title)}</h1>
        ${it.summary ? `<div class="lead">${fgMd(it.summary, V)}</div>` : ""}${secs((it.parts || []).filter((x) => !x.detour))}`;
      const side = (it.parts || []).filter((x) => x.detour);
      if (side.length) html += `<h2>Side steps</h2>${side.map((x) => `<section class="fg-sec"><h3>${esc(x.heading)}</h3>${sayAsk(x.say, x.ask)}${fgMd(x.body, V)}</section>`).join("")}`;
    } else if (secId === "evidence") {
      html += `<div class="eyebrow">Reason to Believe</div><h1>${esc(it.title)}</h1>
        ${it.lead ? `<p class="lead">${fgInline(it.lead, V)}</p>` : ""}
        ${(it.facts || []).length ? `<div class="card facts">${it.facts.map((f) => `<div class="fact"><span class="lbl">${esc(f.label)}</span><div>${fgInline(f.text, V)}</div></div>`).join("")}</div>` : ""}
        ${secs(it.parts)}${it.tips ? `<section class="fg-sec"><h3>In conversation</h3>${fgMd(it.tips, V)}</section>` : ""}`;
    }
    if (it.verses && it.verses.length) html += `<h2>Key verses</h2>${chips(it.verses)}`;
    if (it.related && it.related.length) {
      html += `<h2>Related</h2><div class="chips">${it.related.map((r) => {
        const [s, rid] = r.split("/");
        return FG_SECTION_LABEL[s] ? `<a class="chip" href="#/fg/${s}/${rid}">${esc(rid.replace(/-/g, " "))}</a>` : FG_SITE ? `<a class="chip" target="_blank" rel="noopener" href="${esc(FG_SITE)}#/${esc(r)}">${esc(rid.replace(/-/g, " "))}</a>` : "";
      }).join("")}</div>`;
    }
    html += `<p class="attr">${it.sources && it.sources.length ? "Sources: " + esc(it.sources.join(", ")) + ". " : ""}From your Field Guide.${FG_SITE ? ` <a target="_blank" rel="noopener" href="${esc(FG_SITE)}#/${secId}/${id}">Open there</a>` : ""}</p>`;
    $app.innerHTML = html;
    bindVerseButtons(V);
  }

  // ---------- router ----------
  async function route() {
    const h = location.hash.replace(/^#/, "") || "/";
    const [p, query] = h.split("?");
    const params = new URLSearchParams(query || "");
    const parts = p.split("/").filter(Boolean);
    closePanel();
    window.scrollTo(0, 0);
    SEQ++;
    $app.ontouchstart = $app.ontouchend = null;
    if (parts[0] !== "read") RD = null;
    try {
      if (!parts.length || parts[0] === "search") return await viewSearch(params);
      if (parts[0] === "note") return await viewNote(+parts[1]);
      if (parts[0] === "new") return await viewEdit(null, params);
      if (parts[0] === "edit") return await viewEdit(+parts[1], params);
      if (parts[0] === "notes" && parts[1] === "book") return await viewBookNotes(+parts[2]);
      if (parts[0] === "study") return await viewStudy(decodeURIComponent(p.slice("/study/".length)), params);
      if (parts[0] === "notes") return await viewNotes(params);
      if (parts[0] === "books") return await viewBooks();
      if (parts[0] === "book") return await viewBook(+parts[1]);
      if (parts[0] === "read") return await viewChapter(+parts[1] || 43, +parts[2] || 1, params);
      if (parts[0] === "word") return await viewWord(String(parts[1]).toUpperCase());
      if (parts[0] === "library") return await viewLibrary();
      if (parts[0] === "fg" && parts[1]) return await viewFGPage(parts[1], parts[2], params);
      if (parts[0] === "fg") return await viewFG(params);
      $app.innerHTML = `<div class="empty">Page not found. <a href="#/">Home</a></div>`;
    } catch (e) {
      if (e.message !== "signed out" && e.message !== "stale") $app.innerHTML = `<div class="empty">${esc(e.message)}. <a href="#/">Home</a></div>`;
    }
  }

  applySettings();
  window.addEventListener("hashchange", route);
  fetch("/api/me", { credentials: "same-origin" }).then((r) => r.json()).then((me) => {
    if (!me.signedIn) return showLogin();
    // Open where you left off, like a Bible on the nightstand.
    if (!location.hash || location.hash === "#" || location.hash === "#/") { const l = lastRead(); if (l && !sessionStorage.getItem("bn-opened")) { sessionStorage.setItem("bn-opened", "1"); location.replace(`#/read/${l.book}/${l.ch}`); return route(); } }
    route();
  }).catch(() => { $app.innerHTML = '<div class="empty">Cannot reach the server.</div>'; });
})();
