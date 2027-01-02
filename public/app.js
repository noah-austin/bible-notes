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

  // A failed connection reads as "offline" rather than a browser error message.
  const fetchApi = (u, o) => fetch(u, o).catch(() => { throw Object.assign(new Error("You're offline"), { offline: true }); });
  async function api(path, opts = {}) {
    const my = SEQ;
    const res = await fetchApi("/api" + path, {
      method: opts.method || "GET",
      headers: opts.body ? { "Content-Type": "application/json" } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
      keepalive: !!opts.keepalive,
    });
    if (res.status === 401 && path !== "/login") { showLogin(); throw new Error("signed out"); }
    const data = await res.json().catch(() => ({}));
    if (!opts.method && !opts.any && my !== SEQ) throw new Error("stale");
    if (!res.ok) { const e = new Error(data.error || "Request failed"); e.status = res.status; throw e; }
    return data;
  }
  // Answers kept in memory for this visit. They expire after 15 minutes, so an app left open for days
  // (an iPad keeps it running) still picks up new commentaries and other changes on the server.
  const cache = new Map(), CACHE_MS = 15 * 60e3;
  const cached = (path) => {
    const hit = cache.get(path);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.p;
    const p = api(path, { any: true }).catch((e) => { cache.delete(path); throw e; });
    cache.set(path, { p, at: Date.now() });
    return p;
  };
  // Coming back to the app after a while starts with fresh answers.
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > CACHE_MS) cache.clear();
  });

  // ---------- icons (line drawings) ----------
  const ICONS = {
    book: '<path d="M3 5.5c3-1.4 6-1.2 9 .8 3-2 6-2.2 9-.8V19c-3-1.4-6-1.2-9 .8-3-2-6-2.2-9-.8z"/><path d="M12 6.3v13.5"/>',
    note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h7M9 16h5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    home: '<path d="M4 10.5 12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>',
    guide: '<circle cx="12" cy="12" r="9"/><path d="M16 8l-2.6 5.4L8 16l2.6-5.4z" fill="currentColor" stroke-linejoin="round"/>',
    talk: '<path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H12l-4 3.2V16H5.5A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5z" stroke-linejoin="round"/>',
    print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><path d="M7 14h10v6H7z"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    down: '<path d="m7 10 5 5 5-5"/>', up: '<path d="m7 14 5-5 5 5"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    ext: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
    tag: '<path d="M3.5 12.5V4h8.5l8.5 8.5-8 8z"/><circle cx="8" cy="8.5" r="1.3"/>',
    pin: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    swap: '<path d="M4 8h13l-3.5-3.5"/><path d="M20 16H7l3.5 3.5"/>',
    layers: '<path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-3.8 3.8-5.5 7-5.5s6 1.7 7 5.5"/>',
  };
  const icon = (n, cls) => `<svg class="i ${cls || ""}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

  // ---------- offline ----------
  // sw.js keeps the app and everything it has read on this device. Here: the Offline badge, keeping the whole
  // library (every study and note, and the chapters and commentary they cover) fresh, the whole-Bible download,
  // and quick notes written while offline (sent when the connection comes back).
  const SW = "serviceWorker" in navigator;
  if (SW) navigator.serviceWorker.register("/sw.js").catch(() => {});
  function swPost(msg) { return SW && navigator.serviceWorker.ready.then((r) => r.active && r.active.postMessage(msg)); }
  function onlineState() {
    document.body.classList.toggle("offline", !navigator.onLine);
    let b = document.getElementById("offbadge");
    if (!navigator.onLine && !b) { b = document.createElement("div"); b.id = "offbadge"; b.className = "off-badge"; b.textContent = "Offline"; b.title = "Showing what's saved on this device. Changes are kept and sent when you're back online."; document.body.appendChild(b); }
    if (navigator.onLine && b) b.remove();
  }
  window.addEventListener("online", () => { onlineState(); sendPending(); setTimeout(keepLibrary, 3000); });
  window.addEventListener("offline", onlineState);

  async function keepLibrary(force) {
    if (!SW || !navigator.onLine) return;
    const last = load("bn-kept-at", 0);
    if (!force && Date.now() - last < 3 * 3600e3) return;
    const all = await api("/docs?limit=500", { any: true }).catch(() => null);
    if (!all) return;
    const urls = new Set(["/api/me", "/api/meta", "/api/fg", "/api/docs?kind=study&limit=8", "/api/docs?kind=note&limit=5", "/api/docs?" + qs({ tag: "" }), "/api/docs?limit=500"]);
    const chs = new Set();
    for (const d of all.docs) {
      urls.add("/api/docs/" + d.id);
      for (const r of Refs.extract(d.passage || "")) {
        if (!r.book) continue;
        urls.add("/api/book/" + r.book);
        const a = r.ch || 1, z = r.ch2 || r.ch || Math.min(Refs.chapters(r.book), 3);
        for (let c = a; c <= z && c - a < 30; c++) chs.add(r.book + "/" + c);
      }
    }
    const l = lastRead();
    if (l) for (let c = Math.max(1, l.ch - 1); c <= Math.min(Refs.chapters(l.book), l.ch + 3); c++) chs.add(l.book + "/" + c);
    for (const k of [...chs].slice(0, 120)) { urls.add("/api/read/" + k); urls.add("/api/commentary/" + k); }
    swPost({ type: "keep", urls: [...urls], id: "library" });
    save("bn-kept-at", Date.now());
  }
  // The text of every chapter (about 7 MB to download), for reading anywhere.
  function keepBible(onProgress) {
    const urls = [];
    for (let b = 1; b <= 66; b++) for (let c = 1; c <= Refs.chapters(b); c++) urls.push(`/api/read/${b}/${c}`);
    const h = (e) => { if (e.data && e.data.id === "bible") { onProgress(e.data); if (e.data.done === e.data.total) { navigator.serviceWorker.removeEventListener("message", h); if (!e.data.failed) save("bn-bible-kept", Date.now()); } } };
    navigator.serviceWorker.addEventListener("message", h);
    swPost({ type: "keep", urls, id: "bible" });
  }

  // Quick notes written offline wait here and are sent when the connection comes back.
  async function sendPending() {
    const list = load("bn-pending", []);
    if (!list.length || !navigator.onLine) return;
    const left = [];
    for (const n of list) await api("/docs", { method: "POST", any: true, body: n }).catch((e) => { if (e.offline || !e.status || e.status >= 500) left.push(n); });
    save("bn-pending", left);
    if (left.length < list.length) { META = null; toast(`Sent ${plural(list.length - left.length, "note")} written offline`); }
  }

  // ---------- reading settings ----------
  let SET = { theme: "auto", size: 1.14, inline: false, italic: true, fnm: true, red: false, ...load("bn-set", {}) };
  const darkQ = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
  function applySettings() {
    const t = SET.theme === "auto" ? (darkQ && darkQ.matches ? "night" : "paper") : SET.theme;
    document.documentElement.dataset.theme = t;
    document.documentElement.style.setProperty("--read-size", SET.size + "rem");
    const cl = document.documentElement.classList;
    cl.toggle("t-ital", SET.italic !== false); cl.toggle("t-fnm", SET.fnm !== false); cl.toggle("t-red", !!SET.red);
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
    const TABS = [["read", "Read", "book", readHref()], ["notes", "Notebook", "note", "#/notes"], ["search", "Home", "home", "#/"], ["fg", "Field Guide", "guide", "#/fg"]];
    $tabs.innerHTML = TABS.map(([id, label, ic, href]) => `<a href="${href}" class="${id === tab ? "on" : ""}">${icon(ic)}<span>${label}</span></a>`).join("");
    $top.innerHTML = `<div class="slot">${top.left || ""}</div><div class="mid">${top.mid || ""}</div><div class="slot r">${top.right || ""}</div>`;
    $app.className = "wrap" + (top.read ? " read" : "");
    const t = $top.querySelector(".mid").textContent.replace(/\s+/g, " ").trim();
    document.title = t && t !== "Darash" ? `${t} - Darash` : "Darash";
  }
  const backBtn = (fallback) => `<button class="icon-btn" data-act="back" data-fallback="${esc(fallback || "#/")}" aria-label="Back">${icon("left")}</button>`;
  const newBtn = (passage) => `<a class="icon-btn" href="#/new${passage ? "?" + qs({ passage }) : ""}" aria-label="New study" title="New study (N)">${icon("plus")}</a>`;
  $top.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "back") { if (history.length > 1 && document.referrer !== location.href) history.back(); else location.hash = b.dataset.fallback; }
    if (b.dataset.act === "picker") openPicker(RD ? RD.book : 0, RD ? RD.ch : 0);
    if (b.dataset.act === "settings") openSettings();
  });

  // ---------- panel ----------
  let onPanelClose = null;
  // Is the panel a side column (not a sheet over the text)?
  const wide3Panel = () => { const r = $panel.getBoundingClientRect(); return r.height > innerHeight * 0.8; };
  function openPanel(html, opts = {}) {
    if (onPanelClose) { const f = onPanelClose; onPanelClose = null; f(); }
    $panel.className = "panel" + (opts.short ? " short" : "") + ($panel.hidden ? "" : " show");
    $panel.innerHTML = `<div class="grip"></div>${html}`;
    if ($panel.hidden) {
      $panel.hidden = false; $scrim.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => { $panel.classList.add("show"); $scrim.classList.add("show"); }));
    }
    keepPlace(() => document.body.classList.add("panel-open"));
    onPanelClose = opts.onClose || null;
    return $panel;
  }
  function closePanel() {
    if ($panel.hidden) return;
    $panel.classList.remove("show"); $scrim.classList.remove("show");
    keepPlace(() => document.body.classList.remove("panel-open"));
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
  // Light formatting: paragraphs, "- " bullets, "### " headings, "> " verse boxes, **bold**, *italic*, linked references.
  // Backslash escapes (\* \# \- \> \\) are literal characters; see editor.js.
  const inlineMd = (s) => {
    const lit = [];
    const t = String(s == null ? "" : s).replace(/\\([*#>\-\\.)])/g, (m, c) => "\u0000" + (lit.push(c) - 1) + "\u0001");
    return Refs.linkify(esc(t), (all, r) => `<a class="ref" href="#/read/${r.book}/${r.ch || 1}${r.vs ? "?v=" + r.vs : ""}">${all}</a>`)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>")
      .replace(/\u0000(\d+)\u0001/g, (m, i) => esc(lit[+i]));
  };
  function render(text) {
    const out = [];
    let list = null, para = [], quote = null;
    const flush = () => {
      if (para.length) out.push(/^\*\*(Application|Apply|Pray)\b[^*]*\*\*/i.test(para[0]) ? `<div class="app">${para.map(inlineMd).join("<br>")}</div>` : "<p>" + para.map(inlineMd).join("<br>") + "</p>");
      if (list) out.push(DocEditor.listHtml(list, inlineMd));
      if (quote) out.push("<blockquote>" + quote.map(inlineMd).join("<br>") + "</blockquote>");
      para = []; list = null; quote = null;
    };
    String(text || "").split(/\r?\n/).forEach((line) => {
      const t = line.trim();
      if (!t) return flush();
      let m;
      const li = DocEditor.listLine(line);
      if (li) { if (!list) flush(); (list = list || []).push(li); return; }
      if ((m = t.match(/^>\s?(.*)/))) { if (!quote) flush(); (quote = quote || []).push(m[1]); return; }
      if (list || quote) flush();
      if ((m = t.match(/^#{1,4}\s+(.*)/))) { flush(); out.push("<h3>" + inlineMd(m[1]) + "</h3>"); return; }
      para.push(t);
    });
    flush();
    return out.join("");
  }

  // ---------- documents ----------
  // A study is one document. "## " headings start its sections; each is filed under the verses it names.
  const docHref = (id, anchor) => `#/doc/${id}${anchor && anchor !== "top" ? "?at=" + encodeURIComponent(anchor) : ""}`;
  const docName = (d) => d.title || d.passage || (d.preview ? d.preview.split(/\s+/).slice(0, 6).join(" ") + (d.preview.split(/\s+/).length > 6 ? "..." : "") : "Untitled");
  // The study read like the printed sheet. Each section heading gets a button that opens its verses beside it.
  function renderDoc(d) {
    const ctx = Doc.context(d.passage);
    return Doc.sections(d.body).map((s) => {
      if (!s.heading) return render(s.text);
      const r = Doc.headingRefs(s.heading, ctx)[0];
      const go = r ? `<a class="h-go" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs + "&open=0" : ""}" title="Open ${esc(Refs.format(r))} in the Bible">${icon("book", "sm")}</a>` : "";
      return `<h2 class="sheet-h" id="s-${esc(s.anchor)}"><span>${DocEditor.inline(s.heading)}</span>${go}</h2>` + render(s.text);
    }).join("");
  }
  const markWords = (html, q) => {
    const words = String(q || "").toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    return words.length ? html.replace(new RegExp("(" + words.map((w) => esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gi"), "<mark>$1</mark>") : html;
  };
  // Categories: what kind of study each document is.
  const CATS = ["Precept Lesson Answers", "Section Study", "Topical Study", "Sermon Notes", "Life Group", "Ready Men", "Verse Notes", "Other"];
  const CAT_SHORT = { "Precept Lesson Answers": "Lesson Answers", "Topical Study": "Topical", "Sermon Notes": "Sermon", "Verse Notes": "Note" };
  const catKey = (c) => String(c || "Other").toLowerCase().replace(/[^a-z]+/g, "-");
  const catBadge = (c) => `<span class="cat cat-${catKey(c)}">${esc(CAT_SHORT[c] || c || "Other")}</span>`;
  // Lesson answers in lesson order, other studies in Bible order, then by title.
  function docOrder(a, b) {
    const ln = (d) => { const m = String(d.title).match(/lesson\s+(\d+)/i); return m ? +m[1] : 1e6; };
    const rf = (d) => { const r = Doc.context(d.passage).main[0]; return r ? r.book * 1000 + (r.ch || 0) : 1e9; };
    return ln(a) - ln(b) || rf(a) - rf(b) || String(docName(a)).localeCompare(docName(b));
  }
  // One study or note in a list.
  function docItem(d, o = {}) {
    return `<a class="item" href="${docHref(d.id)}"><div class="t study-t">${o.noCat ? "" : catBadge(d.source)}${esc(docName(d))}</div>${d.subtitle ? `<div class="sub-l">${esc(d.subtitle)}</div>` : ""}
      <div class="m">${dots([d.passage && d.passage !== d.title ? `<span class="on">${esc(d.passage)}</span>` : "", d.sections ? plural(d.sections, "section") : "", esc(date(d.updated_at))])}</div>
      ${!d.sections && d.preview ? `<div class="s">${esc(d.preview)}</div>` : ""}</a>`;
  }
  // Hits grouped by study: the study (with its category) as a header, its sections under it.
  function hitGroups(hits, q) {
    const groups = new Map();
    for (const h of hits) (groups.get(h.doc) || groups.set(h.doc, []).get(h.doc)).push(h);
    return `<div class="hgroups">${[...groups.values()].map((list) => {
      const d = list[0], secs = list.filter((h) => h.heading), top = list.find((h) => !h.heading);
      return `<div class="hgroup"><a class="hg-h" href="${docHref(d.doc)}" data-doc="${d.doc}" data-anchor="top">${catBadge(d.source)}<span class="study-t">${esc(docName(d))}</span>${icon("right", "sm")}</a>
        ${secs.length ? secs.map((h) => `<a class="hg-s" href="${docHref(h.doc, h.anchor)}" data-doc="${h.doc}" data-anchor="${esc(h.anchor)}">
            <div class="t">${esc(h.heading)}</div>${h.at ? `<div class="m"><span class="on">${esc(h.at)}</span>${h.main ? "" : '<span class="faint">mentioned</span>'}</div>` : ""}
            ${h.preview ? `<div class="s">${markWords(esc(h.preview), q)}</div>` : ""}</a>`).join("")
          : d.kind === "note" && top
            ? `<a class="hg-s" href="${docHref(d.doc)}" data-doc="${d.doc}" data-anchor="top">${top.at ? `<div class="m"><span class="on">${esc(top.at)}</span></div>` : ""}${top.preview ? `<div class="s note-s">${markWords(esc(top.preview), q)}</div>` : ""}</a>`
            : `<div class="hg-s quiet">${top && top.at ? `Covers ${esc(top.at)}` : ""}${top && top.preview && q ? `<div class="s">${markWords(esc(top.preview), q)}</div>` : ""}</div>`}</div>`;
    }).join("")}</div>`;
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
    const q = (params.get("q") || "").trim();
    chrome("search", { mid: q ? "Search" : '<span style="font-family:var(--serif);font-size:1.15rem">Darash</span>', right: newBtn() });
    $app.innerHTML = `
      <form class="searchbar" id="sf">${icon("search", "sm")}<input type="search" id="q" placeholder="Search a verse or topic" value="${esc(q)}" autocomplete="off" enterkeyhint="search"><kbd class="hint-k">/</kbd></form>
      <div id="results"><p class="muted small">Loading...</p></div>`;
    document.getElementById("sf").onsubmit = (e) => {
      e.preventDefault();
      const v = document.getElementById("q").value.trim();
      location.hash = v ? "#/search?" + qs({ q: v }) : "#/";
    };
    const $r = document.getElementById("results");
    if (!q) return homeView($r);
    const data = await api("/search?" + qs({ q }));
    if (data.kind === "ref") {
      const r = data.ref;
      $r.innerHTML = `<div class="group-h" style="margin-top:6px"><b>${esc(data.label)}</b>
          <span class="row">${r.ch ? `<a class="btn" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}">Read</a>` : `<a class="btn" href="#/book/${r.book}">Chapters</a>`}<button class="btn" data-new>${icon("plus")}Study</button></span></div>`
        + (data.text ? `<div class="passage-text">${esc(data.text)} <span class="faint tiny">${esc(data.translation)}</span></div>` : "")
        + (data.sections.length ? `<h2>In your notebook</h2>${hitGroups(data.sections)}` : `<div class="empty">Nothing in your notebook on ${esc(data.label)} yet.</div>`)
        + fgList(data.fieldGuide, "From your Field Guide");
      $r.querySelector("[data-new]").onclick = () => newStudy(data.label);
      return;
    }
    const kv = data.keyVerses || [], cN = (data.commentary || []).length;
    const comHits = (data.commentary || []).map((c) => {
      const ref = `${Refs.name(c.book)} ${c.chapter}${c.vs ? ":" + c.vs + (c.ve && c.ve !== c.vs ? "-" + c.ve : "") : ""}`;
      const snip = esc(c.snippet || "").replace(/&lt;&lt;/g, "<mark>").replace(/&gt;&gt;/g, "</mark>");
      return `<a class="item" href="#/read/${c.book}/${c.chapter}?tab=commentary&c=${encodeURIComponent(c.slug)}${c.vs ? "&v=" + c.vs : ""}">
        <div class="t">${esc(ref)}</div><div class="m"><span class="k">${esc(c.short || c.title)}</span></div><div class="s">${snip}</div></a>`;
    }).join("");
    $r.innerHTML = `<h1 style="margin-top:4px">${esc(q)}</h1><p class="muted small">${[plural(data.hits.length, "section"), data.fieldGuide.length ? plural(data.fieldGuide.length, "Field Guide page") : "", cN ? plural(cN, "commentary entry", "commentary entries") : ""].filter(Boolean).join(", ")}</p>`
      + (data.hits.length ? `<h2>In your notebook</h2>${hitGroups(data.hits, q)}` : "")
      + (kv.length ? `<h2>Key verses</h2><div class="list">${kv.map((k) => `<a class="item" href="#/read/${k.book}/${k.ch}?v=${k.vs}"><div class="t" style="color:var(--gold)">${esc(k.label)}</div>${k.text ? `<div class="s" style="-webkit-line-clamp:3">${esc(k.text)}</div>` : ""}</a>`).join("")}</div>` : "")
      + fgList(data.fieldGuide, "From your Field Guide") + (comHits ? `<h2>In your commentaries</h2><div class="list">${comHits}</div>` : "")
      + (!data.hits.length && !data.fieldGuide.length && !comHits ? `<div class="empty">Nothing found.</div>` : "");
  }

  // ---------- home ----------
  // A desk to sit down at: where you left off in the Bible, the study you were last in, a Greek or
  // Hebrew word from the chapter you are reading, then your recent work and the way into everything else.
  const dayNo = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5);
  function wordOfDay(lg) {
    if (!lg || !lg.verses) return null;
    const seen = new Set(), pool = [];
    for (const v of lg.verses) for (const w of v.words) {
      const c = w.code || "", ok = lg.lang === "greek" ? /^(N-|V-|A-)/.test(c) && !/-(P|PRI|LI|OI)$/.test(c) : /^H(Nc|V|Aa)/.test(c);
      if (!ok || !w.strong || !w.gloss || !/^[a-z]/.test(w.gloss.replace(/^[^a-zA-Z]+/, "")) || seen.has(w.strong)) continue;
      seen.add(w.strong); pool.push({ ...w, v: v.v });
    }
    return pool.length ? pool[(dayNo() * 7919) % pool.length] : null;
  }
  async function homeView($r) {
    $app.classList.add("home");
    const last = lastRead() || { book: 43, ch: 1, label: "John 1" };
    const [m, st, nt, rd, lg] = await Promise.all([meta(), api("/docs?kind=study&limit=7"), api("/docs?kind=note&limit=4"),
      cached(`/read/${last.book}/${last.ch}`).catch(() => null), cached(`/lang/${last.book}/${last.ch}`).catch(() => null)]);
    const now = new Date(), hr = now.getHours();
    const hello = hr < 5 ? "Good evening" : hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    const items = (rd && rd.items) || [], firstV = items.find((x) => x[0] === "v"), head = items.find((x) => x[0] === "h");
    const here = (rd && rd.docs && rd.docs.docs) || [];
    const contHtml = `<a class="h-cont" href="#/read/${last.book}/${last.ch}">
        <div class="eyebrow">Continue reading</div>
        <div class="h-ref">${esc(last.label || Refs.name(last.book) + " " + last.ch)}</div>
        ${head ? `<div class="h-head">${esc(head[1])}</div>` : ""}
        ${firstV ? `<p class="h-verse"><sup>${firstV[1]}</sup>${esc(plainText(firstV[2]))}</p>` : ""}
        <div class="h-meta">${dots([here.length ? plural(here.length, "study", "studies") + " on this chapter" : "", rd && rd.fieldGuide && rd.fieldGuide.length ? plural(rd.fieldGuide.length, "Field Guide page") : ""].filter(Boolean))}</div>
      </a>
      <div class="h-acts"><a class="btn primary" href="#/read/${last.book}/${last.ch}">${icon("book", "sm")}Read</a><a class="btn" href="#/read/${last.book}/${last.ch}?tab=commentary">${icon("layers", "sm")}Commentary</a><button class="btn" data-act="picker-home">${icon("grid", "sm")}Go to</button></div>`;
    const w = wordOfDay(lg);
    const wordHtml = w ? `<a class="h-word" href="#/word/${esc(w.strong)}">
        <div class="eyebrow">${lg.lang === "greek" ? "Greek" : "Hebrew"} word of the day</div>
        <div class="h-lemma" lang="${lg.lang === "greek" ? "grc" : "he"}">${esc(w.lemma || w.w)}</div>
        <div class="h-tr">${esc(w.tr)}<span class="dot"></span>Strong's ${esc(String(w.strong).replace(/^([GH])0*(\d+).*$/, "$1$2"))}</div>
        <div class="h-gloss">${esc(w.gloss)}</div>
        <div class="h-where">${esc(Refs.name(last.book))} ${last.ch}:${w.v}</div></a>` : "";
    const docs = st.docs || [], top = docs[0], rest = docs.slice(1, 6);
    const topHtml = top ? `<a class="h-study" href="${docHref(top.id)}">
        <div class="eyebrow">Pick up your study</div>
        <div class="h-st">${esc(docName(top))}</div>
        ${top.subtitle ? `<div class="sub-l">${esc(top.subtitle)}</div>` : ""}
        <div class="m">${dots([catBadge(top.source), top.passage && top.passage !== top.title ? `<span class="on">${esc(top.passage)}</span>` : "", top.sections ? plural(top.sections, "section") : "", esc(date(top.updated_at))])}</div></a>` : "";
    const tiles = [["#new", "plus", "New study", "data-new"], ["#/books", "grid", "Books"], ["#/library", "layers", "Commentaries"], ["#/fg", "guide", "Field Guide"]]
      .map(([h, ic, t, a]) => a ? `<button class="h-tile" ${a}>${icon(ic)}<span>${t}</span></button>` : `<a class="h-tile" href="${h}">${icon(ic)}<span>${t}</span></a>`).join("");
    $r.innerHTML = `<div class="h-hello"><div class="h-date">${esc(now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }))}</div><h1>${hello}</h1></div>
      <div class="h-grid">
        <div class="h-main">
          <section class="h-card h-reading o1">${contHtml}</section>
          ${topHtml ? `<section class="h-card o3">${topHtml}</section>` : `<section class="h-card o3"><div class="empty">No studies yet. <button class="linkish" data-new>Start one</button>.</div></section>`}
          ${rest.length ? `<div class="o5"><div class="group-h"><h2 style="margin:0">Recent studies</h2><a href="#/notes">All</a></div><div class="list">${rest.map((d) => docItem(d)).join("")}</div></div>` : ""}
        </div>
        <aside class="h-side">
          ${wordHtml ? `<section class="h-card o2">${wordHtml}</section>` : ""}
          <div class="h-tiles o4">${tiles}</div>
          ${nt.docs.length ? `<div class="o6"><div class="group-h"><h2 style="margin:0">Notes</h2><a href="#/notes?by=notes">All</a></div><div class="list">${nt.docs.map((d) => docItem(d)).join("")}</div></div>` : ""}
          ${m.topics.length ? `<div class="o7"><div class="group-h"><h2 style="margin:0">Topics</h2><a href="#/notes?by=topics">All</a></div><div class="chips">${m.topics.slice(0, 12).map((t) => `<a class="chip" href="#/notes?${qs({ tag: t.tag })}">${esc(t.tag)}</a>`).join("")}</div></div>` : ""}
        </aside>
      </div>
      <p class="attr row h-foot"><a href="/api/export.md">Export (Markdown)</a><span class="dot"></span><a href="/api/export.json">Backup (JSON)</a><span class="dot"></span><button class="linkish" data-keys style="font-size:inherit">Keyboard shortcuts</button><span class="dot"></span><button class="linkish" id="signout" style="font-size:inherit">Sign out</button></p>`;
    $r.querySelectorAll("[data-new]").forEach((b) => (b.onclick = () => newStudy("")));
    $r.querySelector("[data-act=picker-home]").onclick = () => openPicker(last.book, last.ch, false);
    $r.querySelector("[data-keys]").onclick = openKeys;
    document.getElementById("signout").onclick = async () => { await flushSave(); await api("/logout", { method: "POST" }).catch(() => {}); swPost({ type: "clear" }); forget("bn-kept-at"); forget("bn-bible-kept"); showLogin(); };
  }

  // ---------- studies library ----------
  async function viewStudies(params) {
    const tag = params.get("tag") || "", by = tag ? "studies" : params.get("by") || "studies";
    chrome("notes", { mid: "Notebook", right: newBtn() });
    const [m, data] = await Promise.all([meta(), api("/docs?" + qs({ tag }))]);
    const tabs = [["studies", "Studies"], ["notes", "Notes"], ["bible", "By book"], ["topics", "Topics"]];
    let body = "";
    const studies = data.docs.filter((d) => d.kind === "study"), notes = data.docs.filter((d) => d.kind === "note");
    if (by === "studies") {
      const groups = new Map();
      for (const c of CATS) groups.set(c, []);
      for (const d of tag ? data.docs : studies) (groups.get(d.source) || groups.set(d.source, []).get(d.source)).push(d);
      const used = [...groups].filter(([, l]) => l.length);
      body = (tag ? `<div class="chips"><a class="chip on" href="#/notes">${esc(tag)} ${icon("x", "sm")}</a></div>` : "")
        + (used.length > 1 ? `<div class="jump">${used.map(([c, l]) => `<a href="#" data-jump="cat-${catKey(c)}">${esc(c)} <span class="n">${l.length}</span></a>`).join("")}</div>` : "")
        + (used.map(([src, list]) => `<div class="group-h" id="cat-${catKey(src)}"><b>${esc(src)}</b><span class="faint small">${list.length}</span></div><div class="list">${list.sort(docOrder).map((d) => docItem(d, { noCat: true })).join("")}</div>`).join("")
        || `<div class="empty">No studies yet. <button class="linkish" data-new>Start one</button>.</div>`);
    } else if (by === "notes") {
      body = notes.length ? `<div class="list">${notes.map((d) => docItem(d)).join("")}</div>` : `<div class="empty">No single notes. Tap a verse number while reading to jot one.</div>`;
    } else if (by === "bible") {
      const has = Refs.BOOKS.map((b, i) => [i + 1, b[0], m.counts[i + 1] || 0]).filter((x) => x[2]);
      body = has.length ? `<div class="list">${has.map(([b, name, n]) => `<a class="item row-item" href="#/notes/book/${b}"><div class="t" style="flex:1">${esc(name)}</div><span class="count">${n}</span>${icon("right", "sm")}</a>`).join("")}</div>`
        : `<div class="empty">Nothing filed under a book yet.</div>`;
    } else {
      body = m.topics.length ? `<div class="chips">${m.topics.map((t) => `<a class="chip" href="#/notes?${qs({ tag: t.tag })}">${esc(t.tag)} <span class="n">${t.n}</span></a>`).join("")}</div>` : `<div class="empty">No topics yet. Add some in a study's details.</div>`;
    }
    $app.innerHTML = `<div class="row between"><h1>Notebook</h1><button class="btn" data-new>${icon("plus")}New study</button></div>
      <div class="seg">${tabs.map(([k, l]) => `<a class="${k === by ? "on" : ""}" href="#/notes${k === "studies" ? "" : "?by=" + k}">${l}</a>`).join("")}</div>${body}`;
    $app.querySelectorAll("[data-new]").forEach((b) => (b.onclick = () => newStudy("")));
    bindJump($app);
  }
  // A row of category or section names that scroll to their heading.
  function bindJump(root) {
    root.querySelectorAll("[data-jump]").forEach((a) => (a.onclick = (e) => {
      e.preventDefault();
      const el = document.getElementById(a.dataset.jump);
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 110, behavior: "smooth" });
    }));
  }

  // Everything filed under one book, by chapter.
  async function viewBookStudies(book) {
    const name = Refs.name(book);
    chrome("notes", { left: backBtn("#/notes?by=bible"), mid: esc(name) });
    const data = await api("/search?" + qs({ q: name }));
    const byCh = new Map();
    for (const h of data.sections || []) (byCh.get(h.ch) || byCh.set(h.ch, []).get(h.ch)).push(h);
    $app.innerHTML = `<h1>${esc(name)}</h1>` + ([...byCh].sort((a, b) => a[0] - b[0]).map(([ch, list]) => `<div class="group-h"><b>Chapter ${ch}</b><a href="#/read/${book}/${ch}">Read</a></div>
      ${hitGroups(list.sort((a, b) => (a.vs || 0) - (b.vs || 0)))}`).join("") || `<div class="empty">Nothing filed in ${esc(name)} yet.</div>`);
  }

  async function newStudy(passage, kind) {
    try {
      // A study already open (with something in it) moves beside the new one, to read while you write.
      if (wide() && DK.doc && !DK.side) { collect(); if (DK.doc.title.trim() || DK.doc.body.trim()) { DK.pendingSide = DK.id; DK.wasCom = DK.com; } }
      const d = await api("/docs", { method: "POST", body: { kind: kind || "study", title: "", passage: passage || "", body: "" }, any: true });
      META = null;
      // On a wide screen the Bible stays as it is; the study opens beside it without going through the address.
      if (wide() && RD && document.getElementById("scripture")) await openDesk(d.id, { edit: true });
      else location.hash = `#/doc/${d.id}?edit=1`;
    } catch (e) { DK.pendingSide = 0; if (e.message !== "signed out") toast("Could not start a study: " + e.message); }
  }

  // ---------- the study desk ----------
  // The open study sits beside the Bible: a pane on the right on iPad and computer screens (drag its
  // edge to resize), the whole screen on a phone (the Bible button tucks it away). It stays open
  // while you move around the Bible, so you can tap verses and words on the left as you write.
  const DK = { id: 0, doc: null, edit: false, dirty: false, saving: null, again: false, ed: null, hidden: false, timer: 0 };
  const $desk = document.getElementById("desk");
  const $pill = document.getElementById("deskpill");
  const wide = () => window.matchMedia("(min-width: 760px)").matches;
  // The pane's width is kept as a share of the screen beside the side bar, so it suits portrait and landscape.
  let deskF = load("bn-desk-w", 0);
  if (deskF > 1) deskF = deskF / Math.max(600, window.innerWidth - 84); // older saves were in pixels
  if (deskF) document.documentElement.style.setProperty("--desk-w", `calc((100vw - 84px) * ${Math.min(0.68, Math.max(0.32, deskF)).toFixed(3)})`);

  // Layout of the right side: the study, the commentary, or both. Both side by side (three columns with
  // the Bible) when the screen is wide enough; otherwise tabs at the top of the pane flip between them.
  const $cp = document.getElementById("cpane");
  const threeOk = () => window.innerWidth >= 1100;
  // "Hide the Bible" (for reading from a printed Bible): on iPad and computer widths, while a chapter is open,
  // the study and/or the commentary take the whole screen, side by side when both are open. The top bar stays,
  // so the passage picker and the chapter arrows still move the commentary along.
  DK.nobible = !!load("bn-nobible", false);
  const sideBySide = () => document.body.classList.contains("three");
  // Keep the verse being read at the same spot on screen across a change of layout (a pane or panel
  // opening, the side rail hiding): the text column changes width, so the same scrollY shows other verses.
  function keepPlace(fn) {
    const sc = document.getElementById("scripture");
    const seen = (x) => { const r = x && x.getClientRects()[0]; return r && r.top >= 60 && r.top < innerHeight - 40 ? x : null; };
    const el = sc && (seen(sc.querySelector(".bv.sel")) || [...sc.querySelectorAll(".bv")].find((x) => { const r = x.getClientRects()[0]; return r && r.top >= 100; }));
    const y0 = el ? el.getClientRects()[0].top : 0;
    const out = fn();
    const r = el && el.getClientRects()[0];
    if (r && Math.abs(r.top - y0) > 1) window.scrollBy(0, r.top - y0);
    return out;
  }
  function deskClass() {
    const wasNb = document.body.classList.contains("nobible");
    if (!wasNb) savePos();
    keepPlace(deskClass0);
    if (wasNb && !document.body.classList.contains("nobible") && RD) { const pv = posOf(RD.book, RD.ch); const el = pv > 1 && document.getElementById("v" + pv); if (el) el.scrollIntoView({ block: "start" }); }
  }
  function deskClass0() {
    if (!DK.doc && DK.front === "doc") DK.front = "com";
    if (!DK.com && DK.front === "com") DK.front = "doc";
    const both = !!DK.doc && DK.com, any = !!DK.doc || DK.com;
    const shown = any && (wide() || !DK.hidden);
    const nb = shown && wide() && DK.nobible && !!RD;
    const three = both && (threeOk() || nb);
    document.body.classList.toggle("nobible", nb);
    document.querySelectorAll(".pane-tabs").forEach((t) => (t.outerHTML = paneTabs(t.querySelector(".on[data-dk='front-com']") ? "com" : "doc")));
    if (nb) document.body.classList.remove("calm");
    document.querySelectorAll("[data-dk='nobible']").forEach((b) => {
      b.classList.toggle("on", nb);
      b.title = nb ? "Show the Bible (H)" : "Hide the Bible, for reading from a printed one (H)";
      b.setAttribute("aria-label", nb ? "Show the Bible" : "Hide the Bible");
    });
    const showDoc = shown && !!DK.doc && (three || DK.front === "doc");
    const showCom = shown && DK.com && (three || DK.front === "com");
    document.body.classList.toggle("desk-open", shown);
    document.body.classList.toggle("three", three && wide());
    document.body.classList.toggle("both", both);
    $desk.hidden = !showDoc;
    $cp.hidden = !showCom;
    $pill.hidden = !(any && !shown);
    document.body.classList.toggle("pill-on", !$pill.hidden);
    if (showDoc) growTitles();
    if (any) $pill.innerHTML = DK.front === "com" ? `${icon("layers", "sm")}<span>Commentary</span>` : `${icon("note", "sm")}<span>${esc(docName(DK.doc))}</span>`;
  }
  const comShown = () => DK.com && !DK.side && !$cp.hidden;
  // The title boxes size to their text; that can only be measured while the pane is showing.
  function growTitles() {
    ["edtitle", "edsub"].forEach((k) => { const t = document.getElementById(k); if (t && t.offsetParent) { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; } });
  }
  // Tabs that flip between the study and the commentary when both are open but not side by side.
  const nbBtn = () => { const on = document.body.classList.contains("nobible");
    return `<button class="icon-btn dk-nb${on ? " on" : ""}" data-dk="nobible" aria-label="${on ? "Show" : "Hide"} the Bible" title="${on ? "Show the Bible (H)" : "Hide the Bible, for reading from a printed one (H)"}">${icon("book")}<span class="lbl">Bible</span></button>`; };
  // Closing the last pane turns "hide the Bible" off, so the next pane opened doesn't make the Bible vanish.
  function nobibleOff() { DK.nobible = false; forget("bn-nobible"); }
  function toggleBible() {
    if (!RD || !(DK.doc || DK.com)) return;
    DK.nobible = !DK.nobible;
    if (DK.nobible) save("bn-nobible", 1); else forget("bn-nobible");
    deskClass();
    toast(DK.nobible ? "Bible hidden. Use the arrows at the top to change chapters." : "Bible shown");
  }
  // With the Bible hidden, a verse reference in a pane opens the verse in a panel instead of moving the
  // (hidden) Bible, which would also move the commentary away from the chapter being studied.
  $panel.addEventListener("click", (e) => { const a = e.target.closest("a[href^='#/read/']"); if (a) nbVerse(e, a); });
  function nbVerse(e, a) {
    if (!document.body.classList.contains("nobible")) return false;
    const m = /^#\/read\/(\d+)\/(\d+)\?(?:.*&)?v=(\d+)/.exec(a.getAttribute("href"));
    if (!m) return false;
    e.preventDefault();
    openVerse(+m[1], +m[2], +m[3]);
    return true;
  }
  const comTab = () => DK.side ? `${icon("note", "sm")}<span class="pt-t">${esc(docName(DK.side))}</span>` : `${icon("layers", "sm")}Commentary`;
  const paneTabs = (on) => `<div class="pane-tabs"><button data-dk="front-doc" class="${on === "doc" ? "on" : ""}">${icon("note", "sm")}<span class="pt-t">${DK.side && DK.doc ? esc(docName(DK.doc)) : "Study"}</span></button><button data-dk="front-com" class="${on === "com" ? "on" : ""}">${comTab()}</button></div>`;
  window.addEventListener("resize", deskClass);
  $pill.onclick = () => { DK.hidden = false; deskClass(); };

  // Where the Bible beside a study should open: the section's verses, else the study's passage.
  function deskRef(anchor) {
    if (!DK.doc) return null;
    const refs = Doc.file(DK.doc).filter((r) => r.main);
    return (anchor && refs.find((r) => r.anchor === anchor)) || refs.find((r) => r.sec >= 0 && r.vs) || refs[0] || null;
  }

  // A new study left without a title or any text is thrown away when you move on.
  async function dropIfEmpty() {
    collect();
    const d = DK.doc;
    if (d && !d.title.trim() && !d.body.trim() && !d.subtitle.trim() && !d.tags.length) {
      DK.dirty = false; clearTimeout(DK.timer);
      forget("bn-draft-" + DK.id);
      await api("/docs/" + DK.id, { method: "DELETE", any: true }).catch(() => {});
      META = null;
      return true;
    }
    return false;
  }
  async function openDesk(id, o = {}) {
    const my = DK.seq = (DK.seq || 0) + 1;
    let keep = false;
    if (DK.doc && DK.id !== id) { closePanel(); document.querySelectorAll(".toast.sticky").forEach((t) => t.remove()); }
    if (DK.doc && DK.id !== id && !(await dropIfEmpty())) { await flushSave(); clearTimeout(DK.retry); }
    if (!DK.doc || DK.id !== id || o.reload) {
      let d;
      try { d = await api("/docs/" + id, { any: true }); }
      catch (err) { if (DK.doc && DK.id !== id && !$desk.firstChild) { DK.doc = null; DK.id = 0; deskClass(); } throw err; }
      if (my !== DK.seq) return; // another study was asked for meanwhile
      DK.doc = d; DK.id = id; DK.dirty = false; DK.edit = !!o.edit;
      DK.front = "doc";
      // Changes this device couldn't save last time come back, and are saved now.
      const dr = load("bn-draft-" + id, null);
      if (dr && DRAFT_KEYS.some((k) => JSON.stringify(dr[k]) !== JSON.stringify(d[k]))) {
        DRAFT_KEYS.forEach((k) => (d[k] = dr[k]));
        if (dr.base) d.updated_at = dr.base; // save against what the draft was written on, so a newer copy is a conflict
        DK.dirty = true; DK.edit = true;
        setTimeout(() => { toast("Restored changes that hadn't been saved"); saveDoc(); }, 50);
      } else if (dr) forget("bn-draft-" + id);
    } else { collect(); if (o.edit != null && o.edit !== DK.edit) DK.edit = !!o.edit; else keep = !!$desk.firstChild; }
    DK.hidden = false; DK.front = "doc";
    save("bn-desk", { id });
    // The same study can't also be the one beside it.
    if (DK.side && DK.side.id === id) { DK.side = null; forget("bn-side"); delete $cp.dataset.side; if (DK.com) drawCom(); }
    const m = /^#\/doc\/(\d+)/.exec(location.hash);
    if (m && +m[1] !== id) history.replaceState(null, "", "#/doc/" + id);
    if (!keep) drawDesk();
    deskClass();
    if (o.anchor) scrollDeskTo(o.anchor);
    if (DK.pendingSide) { const sid = DK.pendingSide; DK.pendingSide = 0; if (sid !== id) openSide(sid).catch(() => {}); }
  }

  async function closeDesk() {
    const dropped = await dropIfEmpty();
    if (!dropped) await flushSave();
    if (!dropped && DK.dirty) toast("Not saved yet. Kept on this device; it comes back when you open it.");
    clearTimeout(DK.retry);
    if (DK.id && !dropped && DK.deleted !== DK.id) save("bn-desk-last", { id: DK.id });
    DK.deleted = 0;
    DK.doc = null; DK.id = 0; DK.ed = null; DK.edit = false; DK.dirty = false;
    forget("bn-desk");
    $desk.innerHTML = "";
    if (/^#\/doc\//.test(location.hash)) {
      if (RD) history.replaceState(null, "", `#/read/${RD.book}/${RD.ch}`); // same page, new address: nothing to redraw
      else location.hash = "#/notes";
    }
    // A new study closed empty: the study that was moved beside it comes back to be written in.
    if (dropped && DK.side) { const sid = DK.side.id; DK.side = null; forget("bn-side"); delete $cp.dataset.side; if (!DK.wasCom) { DK.com = false; forget("bn-com"); $cp.innerHTML = ""; } else drawCom(); return openDesk(sid).catch(() => deskClass()); }
    if (!DK.com) nobibleOff();
    deskClass();
  }

  const TOOLS = [["h2", "Section", "Cmd Opt 1"], ["h3", "Sub-heading", "Cmd Opt 3"], ["p", "Text", "Cmd Opt 0"], ["list", "Bullets", "Cmd Shift 8"], ["olist", "Numbers", "Cmd Shift 7"],
    ["quote", "Verse box", "Cmd Shift ."], ["app", "Application", "Cmd Shift A"], ["bold", "<b>B</b>", "Cmd B"], ["italic", "<i>I</i>", "Cmd I"]];

  function drawDesk() {
    const d = DK.doc;
    const secs = Doc.sections(d.body).filter((s) => s.heading);
    $desk.innerHTML = `<div class="dk-split" id="dksplit" title="Drag to resize"></div>${paneTabs("doc")}
      <div class="dk-head">
        <button class="icon-btn dk-min" data-dk="min" aria-label="Show the Bible">${icon("left")}<span class="lbl">Bible</span></button>
        <div class="seg dk-mode"><button data-dk="read" class="${DK.edit ? "" : "on"}">Read</button><button data-dk="edit" class="${DK.edit ? "on" : ""}">Edit</button></div>
        <span class="dk-status" id="dkstatus"></span>
        <div class="dk-acts">
          ${secs.length > 1 ? `<button class="icon-btn" data-dk="toc" aria-label="Sections" title="Sections">${icon("list")}</button>` : ""}
          ${nbBtn()}
          <button class="icon-btn" data-dk="com" aria-label="Commentary beside the text" title="Commentary (C)">${icon("layers")}</button>
          <button class="icon-btn" data-dk="print" aria-label="Print" title="Print">${icon("print")}</button>
          <button class="icon-btn" data-dk="more" aria-label="More" title="More">${icon("more")}</button>
          <button class="icon-btn" data-dk="close" aria-label="Close study" title="Close study (Cmd \\)">${icon("x")}</button>
        </div>
      </div>
      ${DK.edit ? `<div class="dk-tools" id="dktools">${TOOLS.map(([k, l, sc]) => `<button data-fmt="${k}" title="${esc(sc)}">${l}</button>`).join("")}</div>` : ""}
      <div class="dk-body" id="dkbody"><article class="sheet doc">${DK.edit ? editHtml(d) : readHtml(d)}</article></div>`;
    if (DK.edit) bindEditor(); else DK.ed = null;
    status(DK.dirty ? "Not saved" : "");
  }

  function readHtml(d) {
    return `<header class="sheet-top"><h1 class="sheet-title">${esc(docName(d))}</h1>${d.subtitle ? `<p class="sheet-sub">${esc(d.subtitle)}</p>` : ""}
        <div class="sheet-meta">${catBadge(d.source)}${d.passage && d.passage !== d.title ? `<span class="on">${esc(d.passage)}</span>` : ""}</div></header>
      ${d.body.trim() ? `<div class="note-body">${renderDoc(d)}</div>` : `<div class="empty">Nothing written yet. <button class="linkish" data-dk="edit">Start writing</button></div>`}
      <div class="sheet-foot">${esc(d.kind === "note" ? "Note" : "Study")}, updated ${esc(date(d.updated_at))}</div>`;
  }

  function editHtml(d) {
    const src = (META && META.sources) || CATS;
    return `<textarea class="ed-title" id="edtitle" rows="1" placeholder="Title">${esc(d.title)}</textarea>
      <textarea class="ed-sub" id="edsub" rows="1" placeholder="Subtitle or theme (optional)">${esc(d.subtitle)}</textarea>
      <div class="ed-meta">
        <label><span>Passage</span><input type="text" id="edpassage" value="${esc(d.passage)}" placeholder="Matthew 6" autocomplete="off"></label>
        <label><span>Category</span><select id="edsource">${src.map((s) => `<option ${s === d.source ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
        <label class="wide"><span>Topics</span><input type="text" id="edtags" value="${esc(d.tags.join(", "))}" placeholder="e.g. prayer, fasting" autocomplete="off"></label>
      </div>
      <div class="doc-ed note-body" id="doced" role="textbox" aria-multiline="true" aria-label="Study text"></div>
      <p class="ed-help">Type <b>##</b> and a space for a section, <b>###</b> for a sub-heading, <b>&gt;</b> for a verse box, <b>-</b> for a bullet, <b>1.</b> for a numbered list (Tab nests an item). Start a paragraph with <b>Application:</b> for a teal box. Name verses in a section heading ("Verses 2-4: Giving", "John 11:25") and the section appears when you read them.</p>`;
  }

  function bindEditor() {
    const el = document.getElementById("doced");
    el.innerHTML = DocEditor.toHtml(DK.doc.body);
    DK.ed = DocEditor.attach(el, { onChange: dirty });
    const grow = (t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; };
    ["edtitle", "edsub"].forEach((k) => {
      const t = document.getElementById(k);
      grow(t);
      t.oninput = () => { grow(t); dirty(); };
      t.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); (k === "edtitle" ? document.getElementById("edsub") : el).focus(); } };
    });
    ["edpassage", "edsource", "edtags"].forEach((k) => (document.getElementById(k).oninput = dirty));
    document.getElementById("edsource").onchange = dirty;
    const tools = document.getElementById("dktools");
    // Keep the cursor in the text when a toolbar button is pressed.
    tools.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
    tools.addEventListener("mousedown", (e) => e.preventDefault());
    tools.onclick = (e) => {
      const b = e.target.closest("[data-fmt]");
      if (!b) return;
      const k = b.dataset.fmt;
      if (k === "bold" || k === "italic") { DK.ed.restore(); document.execCommand(k); dirty(); } else DK.ed.format(k);
    };
    if (!DK.doc.title) setTimeout(() => document.getElementById("edtitle").focus(), 30);
  }

  function status(t) { const s = document.getElementById("dkstatus"); if (s) s.textContent = t; }
  // Every change is kept on this device (a draft) until the server has it, so nothing is lost to a dropped
  // connection, a closed tab or iOS suspending the app. Drafts are saved on the next open, or when back online.
  const DRAFT_KEYS = ["title", "subtitle", "passage", "source", "tags", "body"];
  function keepDraft() {
    if (!DK.doc || !DK.dirty) return;
    collect();
    const o = { base: DK.doc.updated_at };
    DRAFT_KEYS.forEach((k) => (o[k] = DK.doc[k]));
    save("bn-draft-" + DK.id, o);
  }
  function dirty() {
    DK.dirty = true; status("Editing");
    clearTimeout(DK.timer); clearTimeout(DK.dtimer);
    DK.dtimer = setTimeout(keepDraft, 300);
    DK.timer = setTimeout(saveDoc, 1500);
  }
  // Push drafts of studies that aren't open (left from an earlier failed save).
  async function flushDrafts() {
    for (const k of Object.keys(localStorage)) {
      const m = /^bn-draft-(\d+)$/.exec(k);
      if (!m || (+m[1] === DK.id && DK.doc)) continue;
      const dr = load(k, null);
      if (!dr) continue;
      const body = { base: dr.base };
      DRAFT_KEYS.forEach((x) => (body[x] = dr[x]));
      await api("/docs/" + m[1], { method: "PUT", any: true, body }).then(() => forget(k), (e) => { if (e.status === 404) forget(k); });
    }
  }
  window.addEventListener("online", () => { if (DK.dirty) saveDoc(); flushDrafts().catch(() => {}); });
  // A save that the server refused because another device saved first: keep this device's text if asked.
  function conflict(id = DK.id) {
    document.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = document.createElement("div");
    t.className = "toast sticky";
    t.innerHTML = `<span>This study was changed on another device.</span><button class="linkish" data-k="mine">Keep mine</button><button class="linkish" data-k="theirs">Load theirs</button>`;
    document.body.appendChild(t);
    t.onclick = async (e) => {
      const k = e.target.dataset && e.target.dataset.k;
      if (!k) return;
      t.remove();
      if (DK.id !== id) return;
      if (k === "mine") { DK.force = true; DK.dirty = true; saveDoc(); }
      else { forget("bn-draft-" + DK.id); DK.dirty = false; await openDesk(DK.id, { reload: true }); }
    };
  }
  // Read the editor back into the document.
  function collect() {
    if (!DK.edit || !DK.ed || !DK.doc) return;
    const v = (k) => { const x = document.getElementById(k); return x ? x.value : ""; };
    Object.assign(DK.doc, {
      title: v("edtitle").trim(), subtitle: v("edsub").trim(), passage: v("edpassage").trim(), source: v("edsource") || DK.doc.source,
      tags: v("edtags").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean), body: DK.ed.markdown(),
    });
  }
  async function saveDoc(o = {}) {
    clearTimeout(DK.timer); clearTimeout(DK.retry);
    if (!DK.doc || !DK.dirty) return;
    if (DK.saving) { DK.again = true; return DK.saving; }
    keepDraft();
    const d = DK.doc, id = DK.id, force = DK.force;
    DK.dirty = false; DK.force = false; status("Saving...");
    const body = { base: force ? undefined : d.updated_at };
    DRAFT_KEYS.forEach((k) => (body[k] = d[k]));
    if (d.kindNext) body.kind = d.kindNext;
    DK.saving = api("/docs/" + id, { method: "PUT", any: true, keepalive: !!o.keepalive, body })
      .then((x) => {
        if (DK.id === id && DK.doc === d) {
          d.updated_at = x.updated_at; d.kind = x.kind; delete d.kindNext;
          if (!DK.dirty) { forget("bn-draft-" + id); status("Saved"); }
          deskClass();
        } else forget("bn-draft-" + id);
        META = null;
      })
      .catch((e) => {
        // The draft stays on this device either way.
        if (DK.id !== id) return;
        DK.dirty = true; status("Not saved");
        if (e.status === 409) return conflict(id);
        if (e.message === "signed out") return;
        if (e.offline || !navigator.onLine) { status("Offline: kept on this device"); return; } // sent when back online
        toast("Not saved yet. Kept on this device; trying again.");
        DK.retry = setTimeout(() => saveDoc(), 8000);
      })
      .finally(() => { DK.saving = null; if (DK.again) { DK.again = false; saveDoc(); } });
    return DK.saving;
  }
  async function flushSave() { if (DK.dirty) await saveDoc(); else if (DK.saving) await DK.saving; }
  const leaving = () => { if (DK.dirty) { keepDraft(); saveDoc({ keepalive: true }); } };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leaving(); });
  window.addEventListener("pagehide", leaving);
  window.addEventListener("beforeunload", (e) => { if (DK.dirty) { leaving(); e.preventDefault(); e.returnValue = ""; } });

  function setMode(edit) {
    if (!DK.doc || edit === DK.edit) return;
    collect();
    if (DK.dirty) saveDoc();
    const at = deskSection();
    DK.edit = edit;
    drawDesk();
    if (at) scrollDeskTo(at);
    if (edit && DK.doc.title) { const el = document.getElementById("doced"); if (el && !at) el.focus(); }
  }
  // The section at the top of the pane, so switching Read/Edit keeps your place.
  function deskSection() {
    const body = document.getElementById("dkbody");
    if (!body) return "";
    const hs = [...body.querySelectorAll(DK.edit ? "#doced h2" : "h2.sheet-h")];
    const top = body.getBoundingClientRect().top + 60;
    let i = -1;
    hs.forEach((h, k) => { if (h.getBoundingClientRect().top <= top) i = k; });
    const secs = Doc.sections(DK.doc.body).filter((s) => s.heading);
    return i >= 0 && secs[i] ? secs[i].anchor : "";
  }
  function scrollDeskTo(anchor) {
    const body = document.getElementById("dkbody");
    if (!body || !anchor || anchor === "top") return;
    let el;
    if (DK.edit) {
      const i = Doc.sections(DK.doc.body).filter((s) => s.heading).findIndex((s) => s.anchor === anchor);
      el = i >= 0 ? body.querySelectorAll("#doced h2")[i] : null;
    } else el = body.querySelector("#s-" + CSS.escape(anchor));
    if (!el) return;
    body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 12;
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1400);
  }

  function openToc() {
    collect();
    const secs = Doc.sections(DK.doc.body).filter((s) => s.heading);
    const $p = openPanel(panelHead("Sections") + `<div class="pb"><ol class="toc">${secs.map((s) => `<li><a href="#" data-a="${esc(s.anchor)}"><div class="t">${esc(s.heading)}</div></a></li>`).join("")}</ol></div>`, { short: true });
    $p.querySelectorAll("[data-a]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); closePanel(); DK.hidden = false; deskClass(); scrollDeskTo(a.dataset.a); }));
  }
  function openDeskMore() {
    const d = DK.doc, id = DK.id;
    const $p = openPanel(panelHead(esc(docName(d))) + `<div class="pb"><div class="list">
        <button class="item row-item menu" data-m="side"><div class="t">Open another study beside this one</div></button>
        <button class="item row-item menu" data-m="kind"><div class="t">${d.kind === "note" ? "Make this a study" : "Make this a single note"}</div></button>
        <a class="item row-item menu" href="/api/export.md"><div class="t">Export everything (Markdown)</div></a>
        <button class="item row-item menu danger" data-m="del"><div class="t">Delete ${d.kind === "note" ? "note" : "study"}</div></button></div>
        <p class="faint small" style="margin-top:14px">Created ${esc(date(d.created_at))}. Updated ${esc(date(d.updated_at))}.</p></div>`, { short: true });
    $p.querySelector('[data-m="side"]').onclick = () => pickSide();
    $p.querySelector('[data-m="kind"]').onclick = async () => {
      if (DK.id !== id) return closePanel();
      collect();
      await flushSave();
      d.kindNext = d.kind === "note" ? "study" : "note";
      DK.dirty = true;
      await saveDoc();
      closePanel(); drawDesk();
    };
    $p.querySelector('[data-m="del"]').onclick = async () => {
      if (DK.id !== id) return closePanel();
      if (!confirm(`Delete "${docName(d)}"? This cannot be undone.`)) return;
      clearTimeout(DK.timer); DK.dirty = false; // no autosave racing the delete
      try { await api("/docs/" + id, { method: "DELETE", any: true }); } catch (err) { return toast("Could not delete: " + err.message); }
      forget("bn-draft-" + id); closePanel(); META = null;
      DK.deleted = id;
      await closeDesk(); toast("Deleted");
      if (/^#\/(notes|search|)$/.test(location.hash) || location.hash === "#/") route();
      else refreshChapter().catch(() => {});
    };
  }

  $desk.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dk]");
    if (b) {
      const k = b.dataset.dk;
      if (k === "read") setMode(false);
      if (k === "edit") setMode(true);
      if (k === "close") closeDesk();
      if (k === "com") { if (!DK.com) openCom(); else if (DK.side) comInstead(); else if (sideBySide() && wide()) closeCom(); else { DK.front = "com"; deskClass(); } }
      if (k === "nobible") toggleBible();
      if (k === "front-com") { collect(); if (DK.dirty) saveDoc(); DK.front = "com"; deskClass(); }
      if (k === "min") { DK.hidden = true; deskClass(); }
      if (k === "print") { collect(); if (DK.edit) setMode(false); setTimeout(() => window.print(), 50); }
      if (k === "toc") openToc();
      if (k === "more") openDeskMore();
      return;
    }
    // A reference in the study opens beside it; on a phone the study tucks away to show it.
    const a = e.target.closest("a[href^='#/read/']");
    if (a && nbVerse(e, a)) return;
    if (a && !wide()) { DK.hidden = true; deskClass(); }
  });

  // Drag the pane's left edge to resize (wide screens).
  $desk.addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#dksplit")) return;
    e.preventDefault();
    const move = (ev) => {
      const avail = window.innerWidth - 84, min = Math.min(340, avail * 0.4);
      const w = Math.max(min, Math.min(avail - min, window.innerWidth - ev.clientX));
      DK.deskF = w / avail;
      document.documentElement.style.setProperty("--desk-w", `calc((100vw - 84px) * ${DK.deskF.toFixed(3)})`);
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      if (DK.deskF) save("bn-desk-w", +DK.deskF.toFixed(3));
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  });

  // Three columns (Bible, commentary, study): drag either divider to share the width differently.
  // The left one moves the edge between the Bible and the commentary; the right one, between the commentary
  // and the study. Shares are kept as fractions of the screen beside the side bar.
  const F3 = { c: 1 / 3, d: 1 / 3, n: 0.5, ...load("bn-three", {}) };
  const setF3 = () => {
    // Keep the columns usable on this screen (after a rotation or a smaller window): Bible 380px, panes 260px at least.
    const avail = Math.max(1, window.innerWidth - 84), minP = 260 / avail, minB = 380 / avail;
    if (minB + 2 * minP <= 1) {
      F3.c = Math.max(minP, F3.c); F3.d = Math.max(minP, F3.d);
      const over = F3.c + F3.d - (1 - minB);
      if (over > 0) { const k = (1 - minB - 2 * minP) / (F3.c + F3.d - 2 * minP); F3.c = minP + (F3.c - minP) * k; F3.d = minP + (F3.d - minP) * k; }
    }
    const r = document.documentElement.style; r.setProperty("--f3c", F3.c.toFixed(4)); r.setProperty("--f3d", F3.d.toFixed(4)); r.setProperty("--f3n", F3.n.toFixed(4)); };
  setF3();
  window.addEventListener("resize", () => { clearTimeout(setF3.t); setF3.t = setTimeout(setF3, 150); });
  for (const id of ["sp3a", "sp3b"]) {
    const el = document.createElement("div");
    el.className = "sp3"; el.id = id; el.title = "Drag to resize";
    document.body.appendChild(el);
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault(); el.classList.add("drag");
      const move = (ev) => {
        const avail = window.innerWidth - 84, minP = 260 / avail, minB = 380 / avail;
        const fromRight = (window.innerWidth - ev.clientX) / avail; // share to the right of the pointer
        if (document.body.classList.contains("nobible")) F3.n = Math.max(minP, Math.min(1 - minP, fromRight));
        else if (id === "sp3a") F3.c = Math.max(minP, Math.min(1 - minB - F3.d, fromRight - F3.d));
        else { const tot = F3.c + F3.d; F3.d = Math.max(minP, Math.min(tot - minP, fromRight)); F3.c = tot - F3.d; }
        setF3();
      };
      const up = () => {
        el.classList.remove("drag");
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
        save("bn-three", { c: +F3.c.toFixed(4), d: +F3.d.toFixed(4), n: +F3.n.toFixed(4) });
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    });
  }

  // Put something from the Bible side into the study at the cursor (switching to Edit if needed).
  function toDesk(fn) {
    if (!DK.doc) return false;
    if (DK.front === "com") { DK.front = "doc"; deskClass(); }
    if (!DK.edit) setMode(true);
    fn(DK.ed);
    if (!wide() && DK.hidden) toast("Added to " + docName(DK.doc));
    return true;
  }
  const deskTarget = () => (DK.doc && (collect(), true) ? `<span class="dk-target">${icon("note", "xs")}${esc(docName(DK.doc))}</span>` : "");

  // ---------- commentary beside the text ----------
  // A pane of commentary on the chapter you are reading. It follows you from chapter to chapter, and tapping a
  // verse scrolls it to that verse. It can sit next to an open study (see deskClass).
  DK.com = false; DK.front = "doc"; DK.comSlug = load("bn-com-slug", "");
  // The second study beside gives way to the commentary.
  function comInstead() { DK.side = null; forget("bn-side"); delete $cp.dataset.side; DK.front = "com"; DK.hidden = false; drawCom(); deskClass(); }
  function openCom() {
    collect();
    if (DK.dirty) saveDoc();
    DK.com = true; DK.front = "com"; DK.hidden = false;
    save("bn-com", 1);
    drawCom();
    deskClass();
  }
  function closeCom() {
    forget("bn-com"); forget("bn-side");
    DK.com = false; DK.side = null; DK.front = "doc";
    $cp.innerHTML = ""; delete $cp.dataset.ch; delete $cp.dataset.side;
    if (!DK.doc) nobibleOff();
    deskClass();
  }
  async function drawCom() {
    if (DK.side) return drawSide();
    delete $cp.dataset.side;
    const rd = RD;
    const head = (chips) => `${paneTabs("com")}
      <div class="dk-head">
        <button class="icon-btn dk-min" data-dk="min" aria-label="Show the Bible">${icon("left")}<span class="lbl">Bible</span></button>
        <span class="dk-title">Commentary${rd ? `<span class="faint"> on ${esc(rd.name)} ${rd.ch}</span>` : ""}</span>
        <div class="dk-acts">${nbBtn()}<button class="icon-btn" data-dk="close" aria-label="Close commentary" title="Close commentary (C)">${icon("x")}</button></div>
      </div>${chips || ""}`;
    if (!rd) {
      $cp.innerHTML = head() + `<div class="dk-body"><div class="empty">Open a chapter to see its commentary here.</div></div>`;
      delete $cp.dataset.ch;
      return;
    }
    const keep = document.getElementById("cpbody");
    const sameCh = $cp.dataset.ch === rd.book + ":" + rd.ch && keep;
    if (!sameCh) $cp.innerHTML = head() + `<div class="dk-body" id="cpbody"><p class="faint small">Loading...</p></div>`;
    const data = await cached(`/commentary/${rd.book}/${rd.ch}`).catch(() => ({ commentaries: [] }));
    if (!DK.com || DK.side || RD !== rd) return;
    const list = data.commentaries.filter((c) => c.slug !== "tsk" && c.entries.length);
    const pick = list.find((c) => c.slug === DK.comSlug) || list[0];
    const chips = list.length > 1 ? `<div class="dk-tools">${list.map((c) => `<button data-dk="comsel" data-slug="${esc(c.slug)}" class="${c === pick ? "on" : ""}">${esc(c.short || c.title)}</button>`).join("")}</div>` : "";
    const scroll = sameCh ? keep.scrollTop : 0;
    $cp.innerHTML = head(chips) + `<div class="dk-body" id="cpbody">${pick
      ? `<article class="com-pane"><h1 class="sheet-title">${esc(rd.name)} ${rd.ch}</h1><p class="sheet-sub">${esc(pick.title)}${pick.author ? ", " + esc(pick.author) : ""}</p>
          ${pick.entries.map((e) => comEntry(e, true)).join("")}</article>`
      : `<div class="empty">No commentary on ${esc(rd.name)} ${rd.ch} yet. <a href="#/library">Import some</a>.</div>`}</div>`;
    if (sameCh && pick && pick.slug === $cp.dataset.slug) document.getElementById("cpbody").scrollTop = scroll;
    $cp.dataset.ch = rd.book + ":" + rd.ch;
    $cp.dataset.slug = pick ? pick.slug : "";
  }
  // ---------- a second study beside the first (read only) ----------
  // The commentary pane can hold an older study to read while writing the open one. It takes the commentary's
  // place in every layout (three columns, tabs, Bible hidden). Swap makes it the one you write in.
  DK.side = null;
  async function openSide(id, anchor, o = {}) {
    if (DK.doc && DK.id === id) return;
    const my = DK.sseq = (DK.sseq || 0) + 1;
    const d = await api("/docs/" + id, { any: true });
    if (my !== DK.sseq || (o.restore && !DK.com) || (DK.doc && DK.id === id)) return; // closed or replaced meanwhile
    collect(); if (DK.dirty) saveDoc();
    DK.side = d; DK.com = true; if (!o.restore) DK.front = "com"; DK.hidden = false;
    save("bn-com", 1); save("bn-side", { id });
    delete $cp.dataset.side;
    drawSide();
    deskClass();
    if (anchor && anchor !== "top") { const el = $cp.querySelector("#s-" + CSS.escape(anchor)); const body = document.getElementById("cpbody"); if (el && body) body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 12; }
  }
  function drawSide() {
    const d = DK.side;
    if ($cp.dataset.side === String(d.id)) return;
    $cp.innerHTML = `${paneTabs("com")}
      <div class="dk-head">
        <button class="icon-btn dk-min" data-dk="min" aria-label="Show the Bible">${icon("left")}<span class="lbl">Bible</span></button>
        <span class="dk-title"><span class="faint">Reading </span>${esc(docName(d))}</span>
        <div class="dk-acts">${nbBtn()}
          <button class="icon-btn" data-dk="swap" aria-label="Write in this study instead" title="Write in this study instead">${icon("swap")}</button>
          <button class="icon-btn" data-dk="tocom" aria-label="Show commentary here instead" title="Show commentary here instead">${icon("layers")}</button>
          <button class="icon-btn" data-dk="close" aria-label="Close this study" title="Close this study">${icon("x")}</button></div>
      </div>
      <div class="dk-body" id="cpbody"><article class="sheet doc">${readHtml(d).replace(/<button class="linkish" data-dk="edit">Start writing<\/button>/, "")}</article></div>`;
    $cp.dataset.side = String(d.id);
    delete $cp.dataset.ch;
  }
  async function pickSide() {
    const data = await api("/docs");
    const list = data.docs.filter((d) => d.id !== DK.id);
    const row = (d) => `<button class="item row-item menu" data-side="${d.id}"><div class="t">${esc(docName(d))}<div class="faint small">${catBadge(d.source)}${esc(d.passage || "")}</div></div></button>`;
    const $p = openPanel(panelHead("Open beside your study") + `<div class="pb"><input type="search" id="sideq" placeholder="Filter by title or passage" autocomplete="off" style="margin-bottom:10px">
      <div class="list" id="sidel">${list.map(row).join("")}</div></div>`);
    const q = $p.querySelector("#sideq");
    q.oninput = () => { const t = q.value.toLowerCase().trim(); $p.querySelector("#sidel").innerHTML = list.filter((d) => !t || `${docName(d)} ${d.passage || ""} ${d.source || ""}`.toLowerCase().includes(t)).map(row).join(""); };
    $p.querySelector("#sidel").onclick = (e) => { const b = e.target.closest("[data-side]"); if (b) { closePanel(); openSide(+b.dataset.side).catch((er) => toast(er.message)); } };
  }
  async function swapSide() {
    const a = DK.side, bId = DK.id;
    if (!a) return;
    DK.side = null; delete $cp.dataset.side;
    await openDesk(a.id);
    const back = () => { forget("bn-side"); drawCom(); deskClass(); };
    if (bId) await openSide(bId).catch(back); else back();
    DK.front = "doc"; deskClass();
  }
  $cp.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dk]");
    if (b) {
      const k = b.dataset.dk;
      if (k === "swap") { swapSide().catch((er) => toast(er.message)); return; }
      if (k === "tocom") { comInstead(); return; }
      if (k === "close") closeCom();
      if (k === "nobible") toggleBible();
      if (k === "min") { DK.hidden = true; deskClass(); }
      if (k === "front-doc") { DK.front = "doc"; deskClass(); }
      if (k === "comsel") { DK.comSlug = b.dataset.slug; save("bn-com-slug", DK.comSlug); drawCom(); }
      return;
    }
    const a = e.target.closest("a[href^='#/read/']");
    if (a && nbVerse(e, a)) return;
    if (a && !wide()) { DK.hidden = true; deskClass(); }
  });
  // Scroll the commentary pane to the entry covering a verse.
  function comTo(v) {
    if (!comShown()) return;
    const body = document.getElementById("cpbody");
    if (!body) return;
    const es = [...body.querySelectorAll(".com-entry[data-vs]")];
    const el = es.find((x) => +x.dataset.vs <= v && +x.dataset.ve >= v) || es.filter((x) => +x.dataset.vs <= v).pop();
    if (!el) return;
    body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 10;
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1400);
  }

  async function viewDoc(id, params) {
    const anchor = params.get("at") || "";
    const my = SEQ, onScreen = RD && document.getElementById("scripture") ? { book: RD.book, ch: RD.ch } : null;
    await openDesk(id, { anchor, edit: params.get("edit") === "1" ? true : undefined });
    if (my !== SEQ) return; // the reader moved on while the study loaded
    // The chapter on screen is covered by the study (and no particular section was asked for): leave the Bible as it is.
    const covers = (x) => onScreen && x.book === onScreen.book && x.ch <= onScreen.ch && (x.ch2 || x.ch) >= onScreen.ch;
    const refs = DK.doc ? Doc.file(DK.doc).filter((x) => x.main) : [];
    if (onScreen && RD && RD.book === onScreen.book && RD.ch === onScreen.ch && (anchor ? refs.some((x) => x.anchor === anchor && covers(x)) : refs.some(covers))) {
      const a = anchor && refs.find((x) => x.anchor === anchor && covers(x) && x.vs);
      if (a && a.ch === onScreen.ch) { const el = document.getElementById("v" + a.vs); if (el) el.scrollIntoView({ block: "start" }); }
      return;
    }
    const r = deskRef(anchor);
    const l = lastRead();
    const b = r ? r.book : l ? l.book : 43, c = r ? r.ch : l ? l.ch : 1;
    const p = new URLSearchParams(r && r.vs ? { v: r.vs, open: "0" } : {});
    await viewChapter(b, c, p);
  }

  // ---------- keyboard (iPad Magic Keyboard, computers) ----------
  const KEYS = [
    ["Cmd K", "Go to a passage, or search"], ["/", "Search"], ["Left / Right", "Previous / next chapter"],
    ["Cmd E", "Switch the study between Read and Edit"], ["Cmd S", "Save now (it also saves as you type)"], ["Cmd \\", "Close or reopen the study"],
    ["N", "New study"], ["B", "Back to the place you jumped from"], ["C", "Commentary beside the text (again to close)"], ["H", "Hide or show the Bible, for reading from a printed one"], ["1  2  3  4", "Read, Notebook, Home, Field Guide"], ["Esc", "Close a panel"],
    ["Cmd Opt 1 / 3 / 0", "Section, sub-heading, text"], ["Cmd Shift 8 / 7", "Bullets, numbered list"], ["Tab / Shift Tab", "Nest a list item, or move it back out"], ["Cmd Shift .", "Verse box"], ["Cmd Shift A", "Application box"], ["Cmd B / Cmd I", "Bold, italic"],
  ];
  function openKeys() {
    openPanel(panelHead("Keyboard shortcuts") + `<div class="pb"><dl class="keys">${KEYS.map(([k, t]) => `<dt>${k.split(" ").filter(Boolean).map((x) => `<kbd>${esc(x)}</kbd>`).join("")}</dt><dd>${esc(t)}</dd>`).join("")}</dl>
      <p class="faint small">On the iPad, Cmd is the Command key on the Magic Keyboard; on Windows use Ctrl.</p></div>`, { short: true });
  }
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    const typing = e.target.closest && e.target.closest("input, textarea, select, [contenteditable='true']");
    if (mod && !e.altKey && !e.shiftKey && k === "k") { e.preventDefault(); openPicker(RD ? RD.book : 0, RD ? RD.ch : 0, true); return; }
    if (mod && !e.altKey && k === "s") { e.preventDefault(); if (DK.doc && DK.edit) { DK.dirty = true; saveDoc(); } return; }
    if (mod && !e.altKey && !e.shiftKey && k === "e") { if (DK.doc) { e.preventDefault(); setMode(!DK.edit); } return; }
    if (mod && e.key === "\\") {
      e.preventDefault();
      if (DK.doc && (wide() || !DK.hidden)) closeDesk();
      else if (DK.com && (wide() || !DK.hidden)) closeCom();
      else if (DK.doc || DK.com) { DK.hidden = false; deskClass(); }
      else { const o = load("bn-desk-last", null); if (o) openDesk(o.id).catch(() => {}); }
      return;
    }
    if (typing || mod || e.altKey) return;
    if (e.key === "/") { e.preventDefault(); if (location.hash.startsWith("#/search") || location.hash === "#/" || !location.hash) { const q = document.getElementById("q"); if (q) q.focus(); } else { location.hash = "#/"; setTimeout(() => { const q = document.getElementById("q"); if (q) q.focus(); }, 120); } return; }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "[" || e.key === "]") && RD) {
      const a = document.querySelector(e.key === "ArrowLeft" || e.key === "[" ? ".edge-nav.p" : ".edge-nav.n");
      if (a) { e.preventDefault(); location.hash = a.getAttribute("href"); }
      return;
    }
    if (k === "c") { e.preventDefault(); if (DK.side) comInstead(); else if (DK.com && (comShown() || !DK.doc)) closeCom(); else if (DK.com) { DK.front = "com"; DK.hidden = false; deskClass(); } else openCom(); return; }
    if (k === "h" && (DK.doc || DK.com) && wide()) { e.preventDefault(); toggleBible(); return; }
    if (k === "n") { e.preventDefault(); newStudy(RD ? `${RD.name} ${RD.ch}` : ""); return; }
    if (k === "b" && RD) { const b = backSpot(RD.book, RD.ch); if (b) { e.preventDefault(); location.hash = `#/read/${b.book}/${b.ch}`; } return; }
    if (e.key === "?") { e.preventDefault(); openKeys(); return; }
    if (/^[1-4]$/.test(e.key)) { const t = $tabs.querySelectorAll("a")[+e.key - 1]; if (t) { e.preventDefault(); location.hash = t.getAttribute("href"); } }
  });

  // ---------- books and the passage picker ----------
  function bookListHtml(cur) {
    const row = (b, i) => `<div class="bk-row"><button data-book="${i + 1}" class="${i + 1 === cur ? "cur" : ""}"><span>${esc(b[0])}</span></button></div>`;
    const books = Refs.BOOKS;
    return `<div class="testament-h">Old Testament</div><div class="bk-list">${books.slice(0, 39).map(row).join("")}</div>
      <div class="testament-h" style="margin-top:20px">New Testament</div><div class="bk-list">${books.slice(39).map((b, i) => row(b, i + 39)).join("")}</div>`;
  }
  async function chapterGridHtml(book, cur) {
    const d = await cached(`/book/${book}`).catch(() => ({ chapters: Refs.chapters(book), counts: {} }));
    let g = "";
    for (let c = 1; c <= d.chapters; c++) g += `<a class="${c === cur ? "cur" : ""}" href="#/read/${book}/${c}">${c}</a>`;
    return `<div class="ch-grid">${g}</div>`;
  }
  async function openPicker(curBook, curCh, focus) {
    // Keys typed while the book list loads go into the box once it's there.
    let early = "";
    const grab = (e) => { if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) { early += e.key; e.preventDefault(); e.stopImmediatePropagation(); } };
    document.addEventListener("keydown", grab, true);
    try { await meta(); } catch (e) { /* offline: the box still works */ }
    document.removeEventListener("keydown", grab, true);
    const $p = openPanel(panelHead("Go to") + `<div class="pb"><form id="goto" class="searchbar" style="margin-top:4px">${icon("search", "sm")}<input type="search" id="gotoq" placeholder="Rom 8, Jn 3:16, or a topic" autocomplete="off" enterkeyhint="go"></form><div id="pkhint"></div><div id="pk"></div></div>`);
    const $pk = $p.querySelector("#pk");
    // Every book shows at once, like a Bible's contents page. Tapping a book opens its chapters
    // right under it; the book you are reading starts open.
    let openB = 0;
    const showBook = async (b, scroll = true) => {
      $pk.querySelectorAll(".pk-ch").forEach((x) => x.remove());
      $pk.querySelectorAll(".pk-bk.open").forEach((x) => x.classList.remove("open"));
      if (openB === b && scroll) { openB = 0; return; }
      openB = b;
      const btn = $pk.querySelector(`[data-book="${b}"]`);
      if (!btn) return;
      btn.classList.add("open");
      const box = document.createElement("div");
      box.className = "pk-ch";
      box.innerHTML = `${await chapterGridHtml(b, b === curBook ? curCh : 0)}<p class="small"><a href="#/notes/book/${b}">Studies and notes in ${esc(Refs.name(b))}</a></p>`;
      if (openB !== b) return;
      btn.after(box);
      btn.scrollIntoView({ block: scroll ? "nearest" : "start" });
      if (scroll) box.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    const testament = (name, from, to) => `<div class="testament-h">${name}</div>` + Refs.BOOKS.slice(from, to).map((bk, i) => {
      const n = from + i + 1;
      return `<button class="pk-bk${n === curBook ? " cur" : ""}" data-book="${n}"><span>${esc(bk[0])}</span>${icon("down", "sm")}</button>`;
    }).join("");
    $pk.innerHTML = `<div class="pk-books">${testament("Old Testament", 0, 39)}${testament("New Testament", 39, 66)}</div>`;
    $pk.querySelectorAll("[data-book]").forEach((b) => (b.onclick = () => showBook(+b.dataset.book)));
    $p.querySelector("#goto").onsubmit = (e) => {
      e.preventDefault();
      const v = $p.querySelector("#gotoq").value.trim();
      const r = Refs.extract(v)[0] || Refs.parse(v);
      if (r && r.book && r.ch) location.hash = `#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}`;
      else if (r && r.book) showBook(r.book);
      else if (v) location.hash = "#/search?" + qs({ q: v });
    };
    // Say what Enter will do: open a passage, or search for the words.
    const $hint = $p.querySelector("#pkhint"), $in = $p.querySelector("#gotoq");
    $in.oninput = () => {
      const v = $in.value.trim(), r = v && (Refs.extract(v)[0] || Refs.parse(v));
      $hint.innerHTML = !v ? "" : r && r.book
        ? `<button class="pk-go" type="submit" form="goto">${icon("book", "sm")}<span>Open <b>${esc(r.ch ? Refs.format(r) : Refs.name(r.book))}</b></span><kbd>Enter</kbd></button>`
        : `<button class="pk-go" type="submit" form="goto">${icon("search", "sm")}<span>Search your notebook and the Field Guide for <b>${esc(v)}</b></span><kbd>Enter</kbd></button>`;
    };
    if (curBook) showBook(curBook, false);
    const $q = $p.querySelector("#gotoq");
    if (early) { $q.value = early; $q.dispatchEvent(new Event("input")); }
    if (focus || wide() || early) { $q.focus(); setTimeout(() => document.activeElement !== $q && $q.focus(), 40); }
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
      <p class="small"><a href="#/notes/book/${book}">Your studies and notes in ${esc(Refs.name(book))}</a></p>`;
  }

  // ---------- settings ----------
  function openSettings() {
    const sizes = [0.96, 1.04, 1.14, 1.26, 1.4];
    const draw = () => {
      const $p = openPanel(panelHead("Reading") + `<div class="pb">
        <p class="preview">In the beginning was the Word, and the Word was with God, and the Word was God.</p>
        <div class="set-row"><span>Text size</span><div class="sizes"><button data-sz="-1" style="font-size:0.9rem">A</button><button data-sz="1" style="font-size:1.25rem">A</button></div></div>
        <div class="set-row"><span>Theme</span><div class="themes">${[["auto", "linear-gradient(135deg,#fbf8f2 50%,#121417 50%)"], ["paper", "#fbf8f2"], ["sepia", "#f3ead7"], ["night", "#121417"]].map(([t, bg]) => `<button data-th="${t}" class="${SET.theme === t ? "on" : ""}" style="background:${bg}" aria-label="${t}" title="${t === "auto" ? "Match the phone" : t}"></button>`).join("")}</div></div>
        <div class="set-row"><span>Show study sections under verses</span><input type="checkbox" id="inl" ${SET.inline ? "checked" : ""} style="width:22px;height:22px"></div>
        <div class="set-row"><span>Words the translators added in italics</span><input type="checkbox" id="s-ital" ${SET.italic !== false ? "checked" : ""} style="width:22px;height:22px"></div>
        <div class="set-row"><span>Footnote letters in the text</span><input type="checkbox" id="s-fnm" ${SET.fnm !== false ? "checked" : ""} style="width:22px;height:22px"></div>
        <div class="set-row"><span>Words of Jesus in red</span><input type="checkbox" id="s-red" ${SET.red ? "checked" : ""} style="width:22px;height:22px"></div>
        <p class="faint small">A small gold mark by a verse number means a section of one of your studies starts there. Tap a word for its Greek or Hebrew; tap a verse number for your notebook and commentary.</p>
        ${SW ? `<div class="set-row off-row"><span>Offline<span class="faint small" id="offst">${load("bn-bible-kept", 0) ? "The whole Bible text is on this device." : "Your studies, notes and the chapters you open are kept on this device."}</span></span><button class="btn" id="keepbible">${load("bn-bible-kept", 0) ? "Update" : "Download the Bible"}</button></div>` : ""}
        <p><button class="linkish small" id="keys">Keyboard shortcuts</button></p></div>`, { short: true });
      $p.querySelector("#keys").onclick = openKeys;
      const kb = $p.querySelector("#keepbible");
      if (kb) kb.onclick = () => {
        if (!navigator.onLine) return toast("You're offline");
        kb.disabled = true;
        const st = $p.querySelector("#offst");
        keepLibrary(true);
        keepBible((m) => {
          st.textContent = m.done < m.total ? `Downloading: ${Math.round((m.done / m.total) * 100)}%` : m.failed ? `Done, but ${m.failed} chapters failed. Try again.` : "The whole Bible text is on this device.";
          if (m.done === m.total) { kb.disabled = false; kb.textContent = "Update"; }
        });
      };
      $p.querySelectorAll("[data-sz]").forEach((b) => (b.onclick = () => {
        const i = Math.max(0, Math.min(sizes.length - 1, sizes.findIndex((s) => s >= SET.size - 0.001) + +b.dataset.sz));
        SET.size = sizes[i]; applySettings();
      }));
      $p.querySelectorAll("[data-th]").forEach((b) => (b.onclick = () => { SET.theme = b.dataset.th; applySettings(); draw(); }));
      [["#s-ital", "italic"], ["#s-fnm", "fnm"], ["#s-red", "red"]].forEach(([id, k]) => ($p.querySelector(id).onchange = (e) => { SET[k] = e.target.checked; applySettings(); }));
      $p.querySelector("#inl").onchange = (e) => { SET.inline = e.target.checked; applySettings(); if (RD && /^#\/read\//.test(location.hash)) redrawRead(); };
    };
    draw();
  }

  // ---------- reading ----------
  const WORD_RE = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu;
  // Marks in NASB text (see english.js): supplied words, the words of Jesus, footnote places.
  const plainText = (t) => String(t || "").replace(/[\ue000-\ue004]/g, "");
  let FN = null; // footnote letters while a chapter is drawn: { n, at: { verse: ["a", ...] } }
  const fnLetter = (i) => (i >= 26 ? fnLetter(Math.floor(i / 26) - 1) : "") + String.fromCharCode(97 + (i % 26));
  function markup(s, v) {
    return esc(s).replace(/\n/g, "<br>").replace(/[\ue000-\ue004]/g, (m) => {
      if (m === "\ue000") return '<i class="ts">';
      if (m === "\ue002") return '<span class="woj">';
      if (m === "\ue001") return "</i>";
      if (m === "\ue003") return "</span>";
      if (!FN) return "";
      const L = fnLetter(FN.n++);
      (FN.at[v] = FN.at[v] || []).push(L);
      return `<sup class="fnm" data-fn="${v}">${L}</sup>`;
    });
  }
  function wordsHtml(text, v) {
    let out = "", last = 0;
    const brk = (s) => markup(s, v);
    for (const m of text.matchAll(WORD_RE)) { out += brk(text.slice(last, m.index)) + `<span class="w">${esc(m[0])}</span>`; last = m.index + m[0].length; }
    return out + brk(text.slice(last));
  }
  function scriptureHtml(rd, focus) {
    const D = rd.docs || { docs: [], starts: {} }, fgC = rd.fgCounts || {};
    const inline = SET.inline;
    // Studies with sections on this chapter come first.
    // Studies get a card each; quick notes share one compact card, in verse order.
    const covering = D.docs.filter((d) => d.main);
    const studies = covering.filter((d) => d.kind !== "note"), notes = covering.filter((d) => d.kind === "note")
      .sort((a, b) => (+(a.at.split(":")[1] || "0").split("-")[0]) - (+(b.at.split(":")[1] || "0").split("-")[0]));
    const cur = (d) => (DK.id === d.id && DK.doc ? "cur" : "");
    let html = covering.length ? `<div class="ch-studies">${studies.map((d) => `<a href="${docHref(d.id)}" data-doc="${d.id}" class="${cur(d)}">${icon("note", "sm")}<span><b>${esc(docName(d))}</b><span class="faint">${catBadge(d.source)}${d.sections ? plural(d.sections, "section") + " here" : "Covers this chapter"}</span></span>${icon("right", "sm")}</a>`).join("")}
      ${notes.length ? `<div class="ch-notes"><div class="cn-h">${plural(notes.length, "note")}</div>${notes.map((d, i) => `<a href="${docHref(d.id)}" data-doc="${d.id}"${d.at && /:\d/.test(d.at) ? ` data-qv="${parseInt(d.at.split(":")[1], 10)}"` : ""} class="${cur(d)}"${i >= 4 ? " hidden" : ""}><span class="cn-at">${esc(d.at ? d.at.split(":")[1] : "All")}</span><span class="cn-t">${d.title ? `<b>${esc(d.title)}</b> <span class="faint">${esc(d.preview || "")}</span>` : `<span class="plain">${esc(d.preview || "")}</span>`}</span></a>`).join("")}${notes.length > 4 ? `<button class="cn-more" data-cnmore>Show all ${notes.length}</button>` : ""}</div>` : ""}</div>` : "";
    if (!load("bn-tip2", false)) html += `<div class="tip" id="tip"><span>Tap a word for the ${isHeb(rd.book) ? "Hebrew" : "Greek"}. Tap a verse number for your notebook, commentary and cross-references. Marks by a verse number: gold for a study, plum for a note, teal for a Field Guide page.</span><button class="linkish" id="tipx">Got it</button></div>`;
    if (!rd.items.length) return html + `<div class="empty">English text isn't available for this chapter.</div>`;
    let para = [], pending = [];
    const flush = () => {
      if (para.length) html += `<p class="bp">${para.join(" ")}</p>`;
      if (inline && pending.length) html += `<div class="inline-notes">${pending.join("")}</div>`;
      para = []; pending = [];
    };
    FN = { n: 0, at: {} };
    for (const [i, it] of rd.items.entries()) {
      if (it[0] === "h") { flush(); html += `<h3 class="bh">${esc(it[1])}</h3>`; continue; }
      if (it[0] === "s") { flush(); const nv = rd.items.slice(i).find((x) => x[0] === "v"); html += `<p class="bs">${markup(it[1], nv ? nv[1] : 1)}</p>`; continue; }
      if (it[0] === "p") { flush(); continue; }
      const v = it[1], st = D.starts[v] || [], f = fgC[v] || 0;
      // One mark per kind, each its own color: studies (gold), quick notes (plum), Field Guide pages (teal).
      const mark = (list, cls, ic, what) => list.length ? `<span class="nm${cls}" data-doc="${list[0].doc}" data-anchor="${esc(list[0].anchor)}" title="${esc(what + ": " + list.map((x) => x.heading || x.title).join("; "))}">${icon(ic, "xs")}${list.length > 1 ? list.length : ""}</span>` : "";
      const marks = mark(st.filter((x) => x.kind !== "note"), "", "note", "Study") + mark(st.filter((x) => x.kind === "note"), " qn", "edit", "Note")
        + (f ? `<span class="nm fg" title="Field Guide pages">${icon("talk", "xs")}${f > 1 ? f : ""}</span>` : "");
      para.push(`<span class="bv${v === focus ? " focus" : ""}" id="v${v}" data-v="${v}"><sup class="bvn${marks ? " has" : ""}">${v}${marks}</sup>${wordsHtml(it[2], v)}</span>`);
      for (const x of st) pending.push(`<a class="note-mini" href="${docHref(x.doc, x.anchor)}" data-doc="${x.doc}" data-anchor="${esc(x.anchor)}"><span class="on">${rd.ch}:${v}${x.ve ? "-" + x.ve : ""}</span><b>${esc(x.heading || x.title)}</b><span class="sn">${esc(x.title)}</span></a>`);
    }
    flush();
    rd.fnAt = FN.at; FN = null;
    return `<div class="scripture" id="scripture">${html}</div>`;
  }
  // New marks after a note is added or removed: fetch the chapter again and redraw the text where it stands.
  async function refreshChapter() {
    if (!RD || !document.getElementById("scripture")) return;
    const { book, ch, name, mode } = RD;
    const rd = await api(`/read/${book}/${ch}`, { any: true });
    if (!RD || RD.book !== book || RD.ch !== ch) return;
    RD = { ...RD, ...rd, book, ch, name, mode };
    keepPlace(redrawRead);
  }
  function redrawRead() {
    const el = document.getElementById("scripture");
    if (!el || !RD) return;
    el.outerHTML = scriptureHtml(RD, 0);
    bindScripture();
  }

  // ---------- highlights ----------
  // Select words in the text and pick a color (or use a verse panel's colors for the whole verse). A place is
  // verse * 100000 + character offset in the verse's own text: verse numbers, note marks and footnote letters
  // are not counted, so the places don't move when those are shown or hidden. Stored in the database (db.js).
  const HL = [["yellow", "Yellow"], ["green", "Green"], ["blue", "Blue"], ["pink", "Pink"], ["orange", "Orange"]];
  const HLV = 100000, HLEND = 99999;
  // The counted text pieces of the chapter, in order: [textNode, verse, offset of its start in the verse].
  function hlNodes(root) {
    const out = [];
    root.querySelectorAll(".bv[data-v]").forEach((bv) => {
      const v = +bv.dataset.v;
      let off = 0;
      const w = document.createTreeWalker(bv, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest("sup") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
      for (let n = w.nextNode(); n; n = w.nextNode()) { out.push([n, v, off]); off += n.length; }
    });
    return out;
  }
  function paintHl() {
    const sc = document.getElementById("scripture");
    if (!sc || !RD) return;
    const list = RD.highlights || [];
    if (!list.length) return;
    for (const [n, v, off] of hlNodes(sc)) {
      const a = v * HLV + off, b = a + n.length;
      // The pieces of this text node covered by highlights, split at their edges.
      const cuts = [];
      for (const h of list) { const x = Math.max(a, h.s), y = Math.min(b, h.e); if (x < y) cuts.push([x - a, y - a, h.color]); }
      if (!cuts.length) continue;
      cuts.sort((p, q) => p[0] - q[0]);
      const frag = document.createDocumentFragment();
      let at = 0;
      for (const [x, y, col] of cuts) {
        if (x < at) continue;
        if (x > at) frag.appendChild(document.createTextNode(n.data.slice(at, x)));
        const m = document.createElement("mark"); m.className = "hl hl-" + col; m.textContent = n.data.slice(x, y);
        frag.appendChild(m); at = y;
      }
      if (at < n.length) frag.appendChild(document.createTextNode(n.data.slice(at)));
      n.parentNode.replaceChild(frag, n);
    }
  }
  // The selection in the text as a range of places, or null.
  function hlRange() {
    const sel = window.getSelection && getSelection();
    const sc = document.getElementById("scripture");
    if (!sel || sel.isCollapsed || !sel.rangeCount || !sc || !RD) return null;
    const r = sel.getRangeAt(0);
    if (!sc.contains(r.commonAncestorContainer)) return null;
    const hit = hlNodes(sc).filter(([n]) => r.intersectsNode(n));
    if (!hit.length) return null;
    const [n1, v1, o1] = hit[0], [n2, v2, o2] = hit[hit.length - 1];
    let s1 = o1 + (n1 === r.startContainer ? r.startOffset : 0), e2 = o2 + (n2 === r.endContainer ? r.endOffset : n2.length);
    // Leave out spaces at the edges.
    while (s1 < o1 + n1.length && /\s/.test(n1.data[s1 - o1] || "")) s1++;
    while (e2 > o2 && /\s/.test(n2.data[e2 - o2 - 1] || "")) e2--;
    // A selection that stops at the very start of the next verse ends with this one.
    const st = v1 * HLV + s1, en = e2 === 0 && v2 > v1 ? (v2 - 1) * HLV + HLEND : v2 * HLV + e2;
    return en > st ? { book: RD.book, ch: RD.ch, s: st, e: en } : null;
  }
  async function setHl(range, color) {
    const r = await api("/highlights", { method: "POST", body: { ...range, color: color || null }, any: true });
    if (RD && RD.book === range.book && RD.ch === range.ch) {
      RD.highlights = r.highlights;
      // Repaint the marks only: open note boxes, the selected verse and the place on screen stay.
      const sc = document.getElementById("scripture");
      if (!sc) return;
      sc.querySelectorAll("mark.hl").forEach((m) => m.replaceWith(...m.childNodes));
      sc.normalize();
      paintHl();
    }
  }
  const hlDots = (attr) => HL.map(([k, l]) => `<button class="hl-dot hl-${k}" ${attr}="${k}" aria-label="${l}" title="${l}"></button>`).join("")
    + `<button class="hl-dot hl-none" ${attr}="none" aria-label="Remove highlight" title="Remove highlight">${icon("x", "xs")}</button>`;
  // The color bar shows while words in the text are selected.
  const $hlbar = document.createElement("div");
  $hlbar.className = "hlbar"; $hlbar.hidden = true;
  $hlbar.innerHTML = `<span class="hl-l">Highlight</span>${hlDots("data-hl")}`;
  document.body.appendChild($hlbar);
  let hlSel = null, hlT = 0;
  document.addEventListener("selectionchange", () => {
    clearTimeout(hlT);
    hlT = setTimeout(() => { const r = hlRange(); if (r) hlSel = r; $hlbar.hidden = !r; }, 120);
  });
  // Keep the selection when the bar is pressed.
  $hlbar.addEventListener("pointerdown", (e) => e.preventDefault());
  $hlbar.addEventListener("mousedown", (e) => e.preventDefault());
  $hlbar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-hl]");
    if (!b || !hlSel) return;
    const r = hlSel; hlSel = null; $hlbar.hidden = true;
    getSelection().removeAllRanges();
    setHl(r, b.dataset.hl === "none" ? null : b.dataset.hl).catch((er) => toast("Could not save the highlight: " + er.message));
  });
  // Quick notes open right in the text, under their verse's paragraph, full width (not in the side pane).
  // Tap the plum mark again, or the X, to close. Edit there too.
  // Scroll to a verse and open its quick notes in the text.
  function openQnAt(v) {
    closePanel();
    const bv = document.querySelector(`#scripture .bv[data-v="${v}"]`);
    if (!bv) return;
    const r = bv.getClientRects()[0];
    if (!r || r.top < 100 || r.top > innerHeight - 160) bv.scrollIntoView({ block: "start" });
    const sc = document.getElementById("scripture");
    if (!sc.querySelector(`.qn-open[data-v="${v}"]`)) toggleQn(v);
  }
  async function toggleQn(v) {
    const sc = document.getElementById("scripture");
    const open = sc && sc.querySelector(`.qn-open[data-v="${v}"]`);
    if (open) return open.remove();
    const bv = sc.querySelector(`.bv[data-v="${v}"]`);
    const ids = [...new Set((RD.docs.starts[v] || []).filter((x) => x.kind === "note").map((x) => x.doc))];
    if (!bv || !ids.length) return;
    const box = document.createElement("div");
    box.className = "qn-open"; box.dataset.v = v;
    box.innerHTML = `<p class="faint small">Loading...</p>`;
    let at = bv.closest(".bp") || bv;
    while (at.nextElementSibling && at.nextElementSibling.classList.contains("qn-open") && +at.nextElementSibling.dataset.v < v) at = at.nextElementSibling;
    at.after(box);
    try {
      const ds = await Promise.all(ids.map((id) => api("/docs/" + id, { any: true })));
      box._docs = ds;
      box.innerHTML = ds.map(qnCard).join("");
    } catch (err) { box.innerHTML = `<p class="faint small">Could not load: ${esc(err.message)}</p>`; }
  }
  const qnCard = (d) => `<div class="qn-card" data-id="${d.id}"><div class="qn-h"><span class="qn-at">${icon("edit", "xs")}${esc(d.passage || d.title || "Note")}</span>
      <span class="qn-acts"><button class="linkish" data-qn="edit">Edit</button><button class="icon-btn" data-qn="close" aria-label="Close">${icon("x", "sm")}</button></span></div>
      <div class="qn-b">${d.body.trim() ? renderDoc(d) : `<p class="faint">Empty note</p>`}</div></div>`;
  async function qnClick(e) {
    const b = e.target.closest("[data-qn]");
    if (!b) return;
    e.preventDefault();
    const box = b.closest(".qn-open"), card = b.closest(".qn-card"), d = (box._docs || []).find((x) => x.id === +card.dataset.id);
    const k = b.dataset.qn;
    if (k === "close") return box.remove();
    if (!d) return;
    if (k === "edit") {
      card.querySelector(".qn-b").innerHTML = `<textarea class="qn-ta" rows="2">${esc(d.body)}</textarea>
        <div class="row"><button class="btn primary" data-qn="save">Save</button><button class="btn" data-qn="cancel">Cancel</button><button class="btn danger" data-qn="del">Delete</button></div>`;
      const ta = card.querySelector(".qn-ta"); ta.style.height = "auto"; ta.style.height = Math.max(70, ta.scrollHeight + 4) + "px"; ta.focus();
      return;
    }
    if (k === "cancel") { card.outerHTML = qnCard(d); return; }
    if (k === "save") {
      const body = card.querySelector(".qn-ta").value;
      b.disabled = true;
      try {
        const x = await api("/docs/" + d.id, { method: "PUT", any: true, body: { base: d.updated_at, body } });
        Object.assign(d, x); card.outerHTML = qnCard(d); toast("Saved");
      } catch (err) { b.disabled = false; toast("Could not save: " + err.message); }
      return;
    }
    if (k === "del") {
      if (!confirm("Delete this note? This cannot be undone.")) return;
      try { await api("/docs/" + d.id, { method: "DELETE", any: true }); } catch (err) { return toast("Could not delete: " + err.message); }
      META = null; toast("Deleted"); refreshChapter().catch(() => {});
    }
  }
  function bindScripture() {
    const sc = document.getElementById("scripture");
    if (!sc) return;
    paintHl();
    sc.onclick = (e) => {
      if (e.target.closest(".qn-open")) return qnClick(e);
      const sel = window.getSelection && getSelection();
      if (sel && !sel.isCollapsed && sc.contains(sel.anchorNode) && String(sel).trim().length > 1) return; // selecting Bible text, not tapping
      const more = e.target.closest("[data-cnmore]");
      if (more) { more.parentNode.querySelectorAll("a[hidden]").forEach((a) => (a.hidden = false)); more.remove(); return; }
      const mk = e.target.closest("[data-doc]");
      if (mk && mk.classList.contains("qn")) { e.preventDefault(); return toggleQn(+mk.closest(".bv").dataset.v); }
      if (mk && mk.dataset.qv) { e.preventDefault(); return openQnAt(+mk.dataset.qv); }
      if (mk) { e.preventDefault(); return openStudyAt(+mk.dataset.doc, mk.dataset.anchor); }
      const bv = e.target.closest(".bv");
      if (!bv) return;
      const v = +bv.dataset.v;
      // With the commentary open, tapping the verse's text scrolls the commentary to it; the verse number
      // still opens the verse panel.
      if (comShown() && !e.target.closest(".w") && !e.target.closest(".bvn")) { document.querySelectorAll(".bv.sel").forEach((x) => x.classList.remove("sel")); bv.classList.add("sel"); return comTo(v); }
      const w = e.target.closest(".w");
      if (w && RD.words) return openWord(RD.book, RD.ch, v, { i: [...bv.querySelectorAll(".w")].indexOf(w) });
      if (comShown()) comTo(v);
      openVerse(RD.book, RD.ch, v);
    };
    const tx = document.getElementById("tipx");
    if (tx) tx.onclick = (e) => { e.stopPropagation(); save("bn-tip2", true); document.getElementById("tip").remove(); };
  }

  // Open a study at a section: beside the Bible on wide screens, full screen on a phone.
  function openStudyAt(id, anchor) {
    if (wide() && DK.doc && DK.id !== id) return openSide(id, anchor).then(() => toast("Opened beside your study. The swap button writes in it instead.")).catch((e) => toast(e.message));
    if (wide()) return openDesk(id, { anchor }).catch((e) => toast(e.message));
    location.hash = docHref(id, anchor);
  }

  // Original-language data for a chapter, fetched once.
  const langChapter = (b, c) => cached(`/lang/${b}/${c}`).catch(() => null);
  const isHeb = (b) => b <= 39;
  const heb = (w) => String(w || "").replace(/\//g, "");
  const ogForm = (b, w) => String(isHeb(b) ? heb(w) : w).replace(/\u00b6/g, ""); // the source marks paragraphs with a pilcrow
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
  // Plain-English notes on what a word's grammar means, for the parts that change the sense.
  const GRAM = {
    Present: "an ongoing or repeated action", Imperfect: "an ongoing action in the past", Aorist: "a single, whole action (usually past)",
    "2nd Aorist": "a single, whole action (usually past)", Future: "an action still to come", Perfect: "a finished action whose result lasts",
    "2nd Perfect": "a finished action whose result lasts", Pluperfect: "a finished past action whose result lasted then",
    Active: "the subject does it", Middle: "the subject acts for or on itself", Passive: "the subject receives the action",
    "Middle or Passive": "the subject acts on itself or receives the action",
    "Middle Deponent": "active in meaning (the form is middle)", "Passive Deponent": "active in meaning (the form is passive)", "Middle or Passive Deponent": "active in meaning",
    Indicative: "states it as fact", Imperative: "a command", Subjunctive: "what may or should happen", Optative: "a wish (\u201cmay it be\u201d)",
    Infinitive: "the \u201cto ___\u201d form", Participle: "a verb used like an adjective or noun (\u201c___ing\u201d, \u201cthe one who ___\u201d)",
    Nominative: "the subject", Genitive: "\u201cof\u201d: whose, from what, about what", Dative: "\u201cto\u201d, \u201cfor\u201d, \u201cwith\u201d or \u201cin\u201d",
    Accusative: "the object: who or what receives the action", Vocative: "someone spoken to directly",
    Qal: "the simple form of the verb", Niphal: "passive or reflexive (is ___ed, ___s oneself)", Piel: "an intensive or repeated action",
    Pual: "passive of the intensive (is ___ed thoroughly)", Hiphil: "causes it to happen (makes someone ___)", Hophal: "is made to ___",
    Hithpael: "does it to or for oneself", Hitpael: "does it to or for oneself",
    "Consecutive Imperfect": "\u201cand then ___\u201d: moves a story along", "Consecutive Perfect": "\u201cand ___\u201d: continues a command or what will happen",
    Construct: "joined to the next word (\u201c___ of\u201d)",
  };
  const HEB_FORM = { Perfect: "a completed action", Imperfect: "an action not yet complete: future, ongoing or habitual" };
  function grammarNotes(text, heb) {
    const seen = new Set(), out = [];
    String(text || "").replace(/\([^)]*\)/g, "").split(/\s*;\s*/).forEach((p) => {
      const [k, v] = p.split("=").map((x) => (x || "").trim());
      if (!v || seen.has(v)) return;
      const note = (heb && k === "Form" && HEB_FORM[v]) || GRAM[v];
      if (note) { seen.add(v); out.push([v, note]); }
    });
    return out;
  }
  // Strong's numbers in a derivation ("from G3326 (μετά)") become links to that word.
  const strongLinks = (t) => esc(t).replace(/\b([GH])(\d{1,4})\b/g, (m, l, n) => `<a href="#/word/${l}${n}">${l}${n}</a>`);
  // Strong's marks in his KJV lists (X, +, [idiom], [phrase]) dropped for reading.
  const kjvList = (t) => String(t || "").replace(/\[(idiom|phrase)\]\s*/g, "").replace(/(^|[\s,(])[X+]\s+/g, "$1").replace(/\s+,/g, ",").trim();
  const cap = (t) => String(t || "").replace(/^\s*(\w)/, (m, c) => c.toUpperCase());
  // The lexicon's abbreviations, written out.
  const ABBR = [["prop.", "literally"], ["metaph.", "figuratively"], ["absol.", "absolutely"], ["intrans.", "intransitive"], ["trans.", "transitive"],
    ["pass.", "passive"], ["ptcp.", "participle"], ["subst.", "as a noun"], ["adv.", "adverb"], ["freq.", "frequently"], ["esp.", "especially"],
    ["seq.", "followed by"], ["opp. to", "opposite of"], ["sc.", "namely"], ["cl.", "classical Greek"], ["c. gen.", "with the genitive"],
    ["c. acc.", "with the accusative"], ["bibl.", "biblical"], ["eccl.", "church"], ["cf.", "compare"], ["Heb.", "Hebrew"], ["Gr.", "Greek"], ["c. dat.", "with the dative"], ["c. inf.", "with an infinitive"], ["in LXX", "in the Septuagint"]];
  const unabbr = (h) => ABBR.reduce((t, [a, b]) => t.replace(new RegExp("(^|[^A-Za-z])" + a.replace(/[.]/g, "\\.") + "(?=[\\s,;:)\\]]|$)", "g"), "$1" + b), h);
  // New Testament references in the lexicon ("Jhn.13:35") become links. Old Testament ones are left as written:
  // the lexicon cites the Septuagint, whose book names and numbering differ from English Bibles.
  const NT_AB = ["Mat", "Mrk", "Luk", "Jhn", "Act", "Rom", "1Co", "2Co", "Gal", "Eph", "Php", "Col", "1Th", "2Th", "1Ti", "2Ti", "Tit", "Phm", "Heb", "Jas", "1Pe", "2Pe", "1Jn", "2Jn", "3Jn", "Jud", "Rev"];
  const lexRefs = (h) => h.replace(/\b([123]?[A-Z][a-z]{1,2})\.(\d{1,3}):(\d{1,3})/g, (m, ab, c, v) => {
    const i = NT_AB.indexOf(ab === "1Jo" ? "1Jn" : ab);
    if (i < 0 || +c > Refs.chapters(40 + i)) return m;
    return `<a class="ref" href="#/read/${40 + i}/${c}?v=${v}">${esc(Refs.name(40 + i))} ${c}:${v}</a>`;
  });
  function lexHtml(t) { // lexicon text keeps only <b> and <i>
    return esc(t || "").replace(/&lt;(\/?)(b|i)&gt;/g, "<$1$2>").split(/\n+/).map((p) => `<p>${p}</p>`).join("");
  }

  // ---------- reading position and the way back ----------
  // Each chapter remembers the verse at the top of the screen, so you come back to where you were.
  const posOf = (b, c) => (load("bn-pos", {})[b + ":" + c] || 0);
  let ROUTING = 0;
  function savePos() {
    if (ROUTING || !RD || RD.mode !== "read" || !document.getElementById("scripture") || document.body.classList.contains("nobible")) return;
    // The first verse that starts at or below the reading line (where a restored verse is placed: .bv scroll-margin-top).
    const el = [...document.querySelectorAll("#scripture .bv")].find((x) => { const r = x.getClientRects()[0]; return r && r.top >= 100; });
    if (!el) return;
    const v = scrollY < 60 ? 0 : +el.dataset.v, k = RD.book + ":" + RD.ch, pos = load("bn-pos", {});
    if (pos[k] === v) return;
    delete pos[k]; if (v) pos[k] = v;
    const keys = Object.keys(pos); if (keys.length > 300) delete pos[keys[0]];
    save("bn-pos", pos);
    const l = lastRead(); if (l && l.book === RD.book && l.ch === RD.ch) save("bn-last", { ...l, v });
  }
  let posT = 0;
  window.addEventListener("scroll", () => { clearTimeout(posT); posT = setTimeout(savePos, 250); }, { passive: true });
  // "Back to Matthew 10:16": when you jump somewhere (the picker, a cross-reference, a link), the place
  // you left is kept. Turning to the next or previous chapter keeps it; using Back swaps the two places.
  const spotName = (x) => `${Refs.name(x.book)} ${x.ch}${x.v > 1 ? ":" + x.v : ""}`;
  function noteJump(book, ch) {
    const was = lastRead();
    if (!was || (was.book === book && was.ch === ch)) return;
    const lastOf = (b) => Refs.chapters(b);
    const near = (was.book === book && Math.abs(was.ch - ch) === 1)
      || (was.book + 1 === book && ch === 1 && was.ch === lastOf(was.book)) || (was.book - 1 === book && was.ch === 1 && ch === lastOf(book));
    const back = load("bn-back", null);
    if (back && back.book === book && back.ch === ch) save("bn-back", { book: was.book, ch: was.ch, v: posOf(was.book, was.ch) });
    else if (!near) save("bn-back", { book: was.book, ch: was.ch, v: posOf(was.book, was.ch) });
  }
  function backSpot(book, ch) {
    const b = load("bn-back", null);
    return b && !(b.book === book && b.ch === ch) ? { ...b, v: posOf(b.book, b.ch) } : null;
  }
  function backPill(book, ch) {
    const b = backSpot(book, ch);
    return b ? `<a class="backpill" href="#/read/${b.book}/${b.ch}" title="Back (B)">${icon("left", "sm")}<span>Back to <b>${esc(spotName(b))}</b></span></a>` : "";
  }

  async function viewChapter(book, ch, params) {
    const mode = params.get("tab") || "read";
    const focus = +params.get("v") || 0;
    const name = Refs.name(book);
    const label = `${name} ${ch}`;
    // Chapter arrows beside the picker show only while the Bible is hidden (the edge arrows are hidden then).
    const pv = ch > 1 ? [book, ch - 1] : book > 1 ? [book - 1, Refs.chapters(book - 1)] : null;
    const nx = ch < Refs.chapters(book) ? [book, ch + 1] : book < 66 ? [book + 1, 1] : null;
    const nbArrow = (t, ic, lbl) => t ? `<a class="icon-btn nb-only" href="#/read/${t[0]}/${t[1]}" aria-label="${lbl}" title="${lbl} (${ic === "left" ? "Left" : "Right"} arrow)">${icon(ic)}</a>` : `<span class="icon-btn nb-only nb-gap"></span>`;
    chrome("read", {
      read: mode === "read", left: `<a class="icon-btn" href="#/books" aria-label="Books">${icon("grid")}</a>`,
      mid: `${nbArrow(pv, "left", "Previous chapter")}<button class="ref-btn" data-act="picker"><span>${esc(label)}</span>${icon("down")}</button>${nbArrow(nx, "right", "Next chapter")}`,
      right: `<button class="icon-btn aa" data-act="settings" aria-label="Reading settings">Aa</button>${DK.doc ? "" : newBtn(label)}`,
    });
    const [rd, d, com, lang] = await Promise.all([
      api(`/read/${book}/${ch}`),
      mode === "notes" ? api("/search?" + qs({ q: `${Refs.name(book)} ${ch}` })) : null,
      mode === "commentary" ? api(`/commentary/${book}/${ch}`) : null,
      mode === "study" ? langChapter(book, ch) : null,
    ]);
    RD = { ...rd, book, ch, name, mode };
    deskClass();
    noteJump(book, ch);
    save("bn-last", { ...(lastRead() || {}), book, ch, label, v: posOf(book, ch) });
    const chapters = Refs.chapters(book);
    const prev = ch > 1 ? [book, ch - 1] : book > 1 ? [book - 1, Refs.chapters(book - 1)] : null;
    const next = ch < chapters ? [book, ch + 1] : book < 66 ? [book + 1, 1] : null;
    const href = (p) => `#/read/${p[0]}/${p[1]}${mode !== "read" ? "?tab=" + mode : ""}`;
    const nNotes = rd.docs.docs.filter((x) => x.main).length, nFg = rd.fieldGuide.length;
    const nNote = rd.docs.docs.filter((x) => x.main && x.kind === "note").length, nStudy = nNotes - nNote;
    const modes = [["read", "Text"], ["study", isHeb(book) ? "Hebrew" : "Greek"], ["commentary", "Commentary"], ["notes", "Notebook", nNotes + nFg]];
    let body = "";
    const isNasb = /NASB/.test(rd.translation.short);
    if (mode === "read") body = scriptureHtml(RD, focus) + (isNasb
      ? `<p class="attr">Scripture taken from the New American Standard Bible&reg; (NASB), Copyright &copy; 1960, 1962, 1963, 1968, 1971, 1972, 1973, 1975, 1977, 1995 by The Lockman Foundation. Used by permission. www.lockman.org. Word links matched from the BSB translation tables (public domain).</p>`
      : `<p class="attr">Text: ${esc(rd.translation.name)} (public domain). <a href="${gateway(label)}" target="_blank" rel="noopener">Read ${esc(label)} in the NASB 1995</a>. Word links from the BSB translation tables (public domain).</p>`);
    else if (mode === "commentary") {
      const list = com.commentaries;
      if (!list.length) body = `<div class="empty">No commentary on ${esc(label)} yet. <a href="#/library">Open the library</a> to import some.</div>`;
      else {
        const pick = params.get("c") || "";
        const shown = pick ? list.filter((c) => c.slug === pick) : list;
        body = `<div class="chips"><a class="chip ${pick ? "" : "on"}" href="#/read/${book}/${ch}?tab=commentary">All</a>${list.map((c) => `<a class="chip ${c.slug === pick ? "on" : ""}" href="#/read/${book}/${ch}?tab=commentary&c=${c.slug}">${esc(c.short || c.title)}</a>`).join("")}</div>`
          + comGroups(shown, { openAll: !!pick || list.length === 1, openFirst: true }) + `<p class="attr"><a href="#/library">Commentary library</a></p>`;
        body = `<p><button class="btn" id="combeside">${icon("layers")}Read beside the text</button></p>` + body;
      }
    } else if (mode === "notes") {
      const hits = (d.sections || []).sort((a, b) => (a.vs || 0) - (b.vs || 0) || b.main - a.main);
      body = (hits.length ? hitGroups(hits) : `<div class="empty">Nothing in your notebook on ${esc(label)} yet.</div>`)
        + `<p><button class="btn" id="newhere">${icon("plus")}New study on ${esc(label)}</button></p>` + fgList(rd.fieldGuide);
    } else {
      const rtl = lang && lang.lang === "hebrew";
      body = !lang ? `<div class="empty">Original text isn't available for this chapter.</div>` : lang.verses.map((vv) => `<div class="il-verse" id="v${vv.v}">
          <button class="vn" data-v="${vv.v}">${vv.v === 0 ? "Title" : vv.v}${(rd.docs.starts[vv.v] || []).length ? `<span class="mk note">${rd.docs.starts[vv.v].length}</span>` : ""}</button>
          <div class="il-words ${rtl ? "rtl" : ""}">${vv.words.map((w, i) => `<button class="wd" data-v="${vv.v}" data-w="${i}"><span class="og ${rtl ? "he" : ""}">${esc(ogForm(book, w.w))}</span><span class="gl">${esc(gloss(w.gloss))}</span></button>`).join("")}</div></div>`).join("")
        + `<p class="attr">${rtl ? "Hebrew: Leningrad Codex" : "Greek: NA27/28 text"}, word by word with English glosses. Data from STEPBible.org (Tyndale House, Cambridge), CC BY 4.0.</p>`;
    }
    window.scrollTo(0, 0);
    $app.innerHTML = `
      <div class="ch-head"><div class="bk">${esc(name)}</div><div class="cn">${ch}</div>
        <div class="ch-meta">${nStudy ? `<span><b>${nStudy}</b> ${nStudy === 1 ? "study" : "studies"}</span>` : ""}${nNote ? `<span><b>${nNote}</b> ${nNote === 1 ? "note" : "notes"}</span>` : ""}${nFg ? `<span class="fgc"><b>${nFg}</b> Field Guide</span>` : ""}${isNasb ? `<span class="tr-l">NASB 1995</span>` : `<a href="${gateway(label)}" target="_blank" rel="noopener" title="The text here is the BSB. This opens the NASB 1995 on Bible Gateway.">BSB<span class="faint"> / NASB</span>${icon("ext", "xs")}</a>`}</div></div>
      <div class="uline ch-tabs" style="justify-content:center">${modes.map(([k, l, n]) => `<a class="${k === mode ? "on" : ""}" href="#/read/${book}/${ch}${k === "read" ? "" : "?tab=" + k}">${l}${n ? `<span class="n">${n}</span>` : ""}</a>`).join("")}</div>
      ${body}
      <div class="pager">${prev ? `<a href="${href(prev)}"><span>Previous</span>${esc(Refs.name(prev[0]))} ${prev[1]}</a>` : ""}${next ? `<a class="n" href="${href(next)}"><span>Next</span>${esc(Refs.name(next[0]))} ${next[1]}</a>` : ""}</div>
      ${prev ? `<a class="edge-nav p" href="${href(prev)}" aria-label="Previous chapter">${icon("left")}</a>` : ""}${next ? `<a class="edge-nav n" href="${href(next)}" aria-label="Next chapter">${icon("right")}</a>` : ""}
      ${backPill(book, ch)}`;
    if (mode === "read") bindScripture();
    if (DK.com) drawCom().then(() => focus && comTo(focus));
    if (mode === "notes") document.getElementById("newhere").onclick = () => newStudy(label);
    if (mode === "commentary") {
      bindMore($app);
      const cb = document.getElementById("combeside");
      if (cb) cb.onclick = () => { if (params.get("c")) { DK.comSlug = params.get("c"); save("bn-com-slug", DK.comSlug); } location.hash = `#/read/${book}/${ch}`; setTimeout(openCom, 50); };
      if (focus) { const el = [...$app.querySelectorAll(".com[open] .com-entry[data-vs]")].find((x) => +x.dataset.vs <= focus && +x.dataset.ve >= focus); if (el) setTimeout(() => el.scrollIntoView({ block: "start" }), 50); }
    }
    if (mode === "study") {
      $app.querySelectorAll(".wd").forEach((b) => (b.onclick = () => openWord(book, ch, +b.dataset.v, { w: +b.dataset.w })));
      $app.querySelectorAll(".il-verse .vn").forEach((b) => (b.onclick = () => openVerse(book, ch, +b.dataset.v)));
    }
    // Back where you left off in this chapter (unless a verse was asked for).
    if (!focus && mode === "read") { const pv = posOf(book, ch); const el = pv > 1 && document.getElementById("v" + pv); if (el) el.scrollIntoView({ block: "start" }); }
    if (focus && mode !== "commentary") {
      const el = document.getElementById("v" + focus);
      if (el) { el.scrollIntoView({ block: "center" }); setTimeout(() => { if (mode === "read" && params.get("open") !== "0") openVerse(book, ch, focus); }, 60); }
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
      { short: true, onClose: () => { if (s != null) for (let k = s; k <= e; k++) if (ws[k]) ws[k].classList.remove("hit"); } });
    const L = await langChapter(book, ch);
    const verse = L && L.verses.find((x) => x.v === v);
    const words = verse ? verse.words : [];
    const rtl = isHeb(book);
    if (at.w != null && !hits.length && words[at.w]) hits = [[null, null, words[at.w].strong, at.w]];
    const card = (h) => {
      const w = h[3] != null ? words[h[3]] : null;
      const lx = (L && L.lex[h[2]]) || {};
      const form = w ? ogForm(book, w.w) : lx.lemma || "";
      const sg = lx.strongs;
      const gnotes = w && w.code ? grammarNotes(L.morph[w.code], rtl) : [];
      return `<div class="wordcard" data-strong="${esc(h[2])}">
        <div class="wh"><span class="og big ${rtl ? "he" : ""}">${esc(form)}</span><span class="tl">${esc(w ? w.tr : lx.translit || "")}</span></div>
        <div class="gl">${esc(w ? gloss(w.gloss) : lx.gloss || "")}</div>
        <div class="wsec"><div class="wsec-h">Meaning</div>
          ${sg ? `<p class="wmean">${esc(cap(sg.def))}</p>
            ${sg.from ? `<p class="wsub">${strongLinks(cap(sg.from))}</p>` : ""}
            ${sg.kjv ? `<p class="wsub">Translated in the KJV as: ${esc(kjvList(sg.kjv))}</p>` : ""}`
          : `<p class="wmean">${esc(cap(lx.gloss || (w && gloss(w.gloss)) || ""))}</p>`}
          <p class="wsub">Dictionary form <span class="og ${rtl ? "he" : ""}">${esc(lx.lemma || (w && w.lemma) || "")}</span> ${esc(lx.translit || "")}${lx.uses ? `, used in ${plural(lx.uses, "verse")}` : ""} <span class="faint">${esc(sg ? "Strong's " + sg.num : h[2])}</span></p>
        </div>
        ${w && w.code ? `<div class="wsec"><div class="wsec-h">Its form here</div><p class="wform">${esc(parsing(L.morph[w.code]) || w.code)}</p>
          ${gnotes.length ? `<ul class="wgram">${gnotes.map(([k, n]) => `<li><b>${esc(k)}:</b> ${esc(n)}</li>`).join("")}</ul>` : ""}</div>` : ""}
        <details class="wlex"><summary>${rtl ? "Hebrew lexicon entry" : "Lexicon entry (Abbott-Smith)"}</summary><div class="lexdef open"><p class="faint">Loading...</p></div></details>
        <p class="small" style="margin:8px 0 0"><a href="#/word/${esc(h[2])}" style="font-weight:600">Every verse that uses it</a></p>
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
      + `<div class="row" style="margin-top:16px"><button class="btn" id="vstudy">${icon("layers")}Verse study</button>${DK.doc && uniq.length ? `<button class="btn primary" id="wadd">${icon("plus")}Add to study</button>` : ""}</div>`
      + (DK.doc && uniq.length ? `<div class="faint tiny" style="margin-top:6px">Adds the word to ${deskTarget()}</div>` : "");
    $b.querySelector("#vstudy").onclick = () => openVerse(book, ch, v);
    const wadd = $b.querySelector("#wadd");
    if (wadd) wadd.onclick = () => {
      const h = uniq[0], w = h[3] != null ? words[h[3]] : null, lx = (L && L.lex[h[2]]) || {};
      const form = w ? ogForm(book, w.w) : lx.lemma || "";
      const bits = [w ? w.tr : lx.translit, h[2]].filter(Boolean).join(", ");
      const g = w ? gloss(w.gloss) : lx.gloss || "";
      toDesk((ed) => ed.insertHtml(`&nbsp;<b>${esc(form)}</b> (${esc(bits)})${g ? ": " + esc(g) : ""}${english ? `, "${esc(english)}" in ${esc(label)}` : ""} `));
      if (!wide()) closePanel();
    };
    $b.querySelectorAll(".strip .wd").forEach((x) => (x.onclick = () => openWord(book, ch, v, { w: +x.dataset.w })));
    const hitStrip = $b.querySelector(".strip .wd.hit");
    if (hitStrip) hitStrip.scrollIntoView({ inline: "center", block: "nearest" });
    $b.querySelectorAll(".wordcard[data-strong]").forEach(async (c) => {
      const def = c.querySelector(".lexdef");
      try { const x = await cached("/word/" + c.dataset.strong); def.innerHTML = lexRefs(unabbr(lexHtml(x.definition))) || '<p class="faint">No definition.</p>'; }
      catch (err) { def.innerHTML = '<p class="faint">No definition available.</p>'; }
    });
  }

  // ---------- verse study panel ----------
  const QDRAFT = {}; // unsaved quick notes, by verse label
  async function openVerse(book, ch, v, tab) {
    const name = Refs.name(book);
    const label = v ? `${name} ${ch}:${v}` : `${name} ${ch}`;
    document.querySelectorAll(".bv.sel").forEach((x) => x.classList.remove("sel"));
    const bv = document.querySelector(`#scripture .bv[data-v="${v}"]`);
    if (bv) bv.classList.add("sel");
    const nNotes = RD && RD.book === book && RD.ch === ch ? (RD.docs.starts[v] || []).length : 0;
    tab = tab || "notes";
    const T = [["notes", "Notebook", nNotes || ""], ["commentary", "Commentary"], ["compare", "Compare"], ["xref", "Cross-refs"], ["orig", isHeb(book) ? "Hebrew" : "Greek"]];
    const $p = openPanel(panelHead(esc(label), `<a class="icon-btn" title="NASB 1995 on Bible Gateway" target="_blank" rel="noopener" href="${gateway(label)}">${icon("ext")}</a>`)
      + (v && RD && RD.book === book && RD.ch === ch ? `<div class="vhl"><span class="hl-l">Highlight verse</span>${hlDots("data-vhl")}</div>` : "")
      + `<div class="uline" id="vtabs">${T.map(([k, l, n]) => `<button data-t="${k}" class="${k === tab ? "on" : ""}">${l}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div><div class="pb" id="vbody"></div>`,
      { onClose: () => bv && bv.classList.remove("sel") });
    // The panel rises from the bottom: keep the tapped verse above it.
    // (Run again once the tab's content is in, since the sheet grows upward as it fills.)
    let lifted = false;
    const lift = () => { if (lifted || !bv || wide3Panel() || $panel.hidden) return; const r = bv.getClientRects()[0], top = $panel.offsetTop; if (r && top > 120 && r.bottom > top - 12) { window.scrollBy(0, r.bottom - top + 24); lifted = true; } };
    lift();
    const $b = $p.querySelector("#vbody");
    const $vh = $p.querySelector(".vhl");
    if ($vh) $vh.onclick = (e) => { const b = e.target.closest("[data-vhl]"); if (!b) return;
      setHl({ book, ch, s: v * HLV, e: v * HLV + HLEND }, b.dataset.vhl === "none" ? null : b.dataset.vhl)
        .then(() => { const bv = document.querySelector(`#scripture .bv[data-v="${v}"]`); if (bv) bv.classList.add("sel"); }).catch((er) => toast(er.message)); };
    const textP = v ? cached(`/text/${book}/${ch}?v=${v}`).catch(() => null) : Promise.resolve(null);
    const comP = v ? cached(`/commentary/${book}/${ch}?v=${v}`).then((cv) => {
      const all = cv.commentaries.map((c) => ({ ...c, entries: c.entries.filter((e) => e.vs != null) })).filter((c) => c.entries.length);
      return { tsk: all.find((c) => c.slug === "tsk"), list: all.filter((c) => c.slug !== "tsk") };
    }).catch(() => ({ tsk: null, list: [] })) : Promise.resolve({ tsk: null, list: [] });
    // The verse, with the translation's own footnotes on it (NASB: "Lit waters of rest", "Or ...").
    const fns = (RD && RD.book === book && RD.ch === ch && RD.notes && RD.notes[v]) || [];
    const fnL = (RD && RD.book === book && RD.ch === ch && RD.fnAt && RD.fnAt[v]) || [];
    const verseText = async () => { const t = await textP; return (t && t.text ? `<p class="pv">${esc(t.text)}<span class="tr">${esc(t.translation || "BSB")}</span></p>` : "")
      + (fns.length ? `<ul class="vfn">${fns.map((n, i) => `<li>${fnL[i] ? `<b>${fnL[i]}</b>` : ""}${esc(n)}</li>`).join("")}</ul>` : ""); };
    let cur = tab;
    const show = async (t, opts = {}) => {
      cur = t;
      $p.querySelectorAll("#vtabs [data-t]").forEach((x) => x.classList.toggle("on", x.dataset.t === t));
      $b.innerHTML = `<p class="faint small">Loading...</p>`;
      const html = await TABS[t](opts);
      if (cur !== t || !document.body.contains($b)) return;
      const vt = await verseText();
      // The Notebook tab leaves the verse text out (<!--vt--> marks where it would go).
      $b.innerHTML = html.includes("<!--vt-->") ? html.replace("<!--vt-->", "") : vt + html;
      lift();
      $b.scrollTop = 0;
      BIND[t] && BIND[t](opts);
    };
    const TABS = {
      notes: async () => {
        const d = await api(`/verse/${book}/${ch}/${v}`, { any: true }).catch(() => ({ sections: [], fieldGuide: [] }));
        // The tab counts the studies and notes on this verse (not just the sections starting here).
        const nOn = new Set(d.sections.filter((h) => h.main).map((h) => h.doc)).size, tb = $p.querySelector('#vtabs [data-t="notes"]');
        if (tb) tb.innerHTML = `Notebook${nOn ? `<span class="n">${nOn}</span>` : ""}`;
        const ins = DK.doc ? `<div class="to-desk"><div class="faint tiny">Into ${deskTarget()}</div><div class="row">
            <button class="btn primary" data-ins="quote">${icon("plus")}Quote the verse</button><button class="btn" data-ins="ref">Insert ${esc(label)}</button></div></div>` : "";
        // Your notes on the verse and a new note come first, then the quote / insert box, then studies.
        const qn = d.sections.filter((h) => h.kind === "note"), sts = d.sections.filter((h) => h.kind !== "note");
        return (qn.length ? `<h2 class="v-first">Your notes</h2><div class="vqn">${hitGroups(qn)}</div>` : "")
          + `<h2${qn.length ? "" : ` class="v-first"`}>New note</h2><form id="quick" class="quick"><textarea id="quicktext" rows="2" placeholder="Jot a note on ${esc(label)}">${esc(QDRAFT[label] || "")}</textarea>
            <div class="row"><button class="btn ${DK.doc ? "" : "primary"}" id="quicksave">Save note</button><button class="btn" type="button" id="newst">${icon("plus")}New study on ${esc(label)}</button></div></form>`
          + ins + (sts.length ? `<h2>Studies</h2>${hitGroups(sts)}` : "") + `<!--vt-->`
          + fgList(d.fieldGuide, "In your Field Guide");
      },
      commentary: async (o) => {
        const { list } = await comP;
        if (!list.length) return `<div class="empty">No commentary on this verse yet. <a href="#/library">Import some</a>.</div>`;
        return list.map((c, i) => `<details class="com" ${(o.open ? c.slug === o.open : i === 0) ? "open" : ""} data-slug="${esc(c.slug)}">
            <summary><span><span class="nm">${esc(c.short || c.title)}</span><span class="tg">${c.kind ? `<b>${esc(c.kind)}</b> · ` : ""}${esc([c.author, c.tradition].filter(Boolean).join(", "))}</span></span></summary>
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
        if (!tsk) return `<div class="empty">No cross-references yet. Import the Treasury of Scripture Knowledge from the <a href="#/library">library</a>.</div>`;
        const kjv = await cached(`/kjv/${book}/${ch}/${v}`).then((r) => r.text).catch(() => "");
        const keys = [];
        const groups = tsk.entries.map((e) => xrefHtml(e.body, book, e.chapter, kjv, keys)).join("");
        return `<p class="xr-help">Each heading is a word or phrase from this verse. Under it are other verses that use the same word or speak to the same idea. Tap one to read it.</p>`
          + (kjv ? `<div class="xr-kjv"><span class="lbl">King James wording</span>${markKeys(kjv, keys)}<div class="small muted">These references were made for the King James Version, so the headings follow its words.</div></div>` : "")
          + `<div class="xrefs">${groups}</div><p class="attr">Treasury of Scripture Knowledge (public domain).</p>`;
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
        // What's typed here is kept (this visit) if the panel closes before it's saved.
        $b.querySelector("#quicktext").addEventListener("input", (e) => { QDRAFT[label] = e.target.value; });
        f.onsubmit = async (e) => {
          e.preventDefault();
          const body = $b.querySelector("#quicktext").value.trim(), btn = $b.querySelector("#quicksave");
          if (!body || btn.disabled) return;
          btn.disabled = true;
          try {
            await api("/docs", { method: "POST", any: true, body: { kind: "note", passage: label, title: label, body, source: "Verse Notes" } });
            META = null; toast("Saved"); delete QDRAFT[label]; closePanel();
            if (RD && RD.book === book && RD.ch === ch) refreshChapter().catch(() => {});
          } catch (err) {
            btn.disabled = false;
            if (err.offline) {
              save("bn-pending", [...load("bn-pending", []), { kind: "note", passage: label, title: label, body, source: "Verse Notes" }]);
              toast("Offline: kept on this device, sent when you're back online"); closePanel();
            } else if (err.message !== "signed out") toast("Not saved: " + err.message);
          }
        };
        $b.querySelector("#newst").onclick = () => newStudy(label);
        $b.querySelectorAll("[data-ins]").forEach((x) => (x.onclick = async () => {
          if (x.dataset.ins === "ref") { toDesk((ed) => ed.insertHtml("&nbsp;" + esc(label) + "&nbsp;")); return; }
          const t = await textP;
          const words = t && t.text ? t.text.trim().replace(/^[\u201c"]+|[\u201d"]+$/g, "") : "";
          toDesk((ed) => ed.insertBlock(`<blockquote><b>${esc(label)}</b> "${esc(words)}"${words ? ` (${esc(t.translation || "BSB")})` : ""}</blockquote>`));
          if (!wide()) closePanel();
        }));
        $b.querySelectorAll("a[data-doc]").forEach((a) => (a.onclick = (e) => {
          // Your notes open in the text under the verse; studies open beside the Bible (or go to it on a phone).
          if (a.closest(".vqn") && RD && RD.book === book && RD.ch === ch) { e.preventDefault(); return openQnAt(v); }
          if (!wide()) return;
          e.preventDefault(); closePanel(); openStudyAt(+a.dataset.doc, a.dataset.anchor);
        }));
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
  // TSK lines: a key word ("whosoever.") then its references. "1:12" is another chapter of the same book,
  // a bare "15" or "5,6" is a verse of the same chapter, and "Mt 9:13" names its book (which carries on).
  const TSK_AB = { Le: 3, De: 5, Jud: 7, Es: 17, Ec: 21, So: 22 }; // TSK abbreviations the reference parser reads differently
  // Where a TSK key word sits in the KJV verse: the key and the few words after it, up to a punctuation mark.
  const keyRe = (k) => new RegExp("\\b" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+") + "\\b", "i");
  function keyInContext(key, kjv) {
    const m = kjv && key && kjv.match(keyRe(key));
    if (!m) return null;
    let tail = kjv.slice(m.index + m[0].length).split(/[.,;:!?]/)[0];
    const words = tail.trim().split(/\s+/).filter(Boolean);
    tail = words.slice(0, 5).join(" ") + (words.length > 5 ? " ..." : "");
    return { word: m[0], tail };
  }
  function markKeys(kjv, keys) {
    let h = esc(kjv);
    [...new Set(keys)].sort((a, b) => b.length - a.length).forEach((k) => {
      const re = keyRe(esc(k));
      h = h.replace(re, (w) => (/<mark>/.test(w) ? w : `<mark>${w}</mark>`));
    });
    return h;
  }
  function xrefHtml(text, book, ch, kjv, keys) {
    return String(text || "").split(/\n+/).map((line) => {
      line = line.trim();
      if (!line) return "";
      if (!/\d/.test(line)) {
        // "again. or, from above." = the key word, then the KJV margin's other way to translate it
        const [k, alt] = line.replace(/\.$/, "").split(/\.?\s+or,\s+/);
        const key = k.replace(/\.$/, "").trim();
        if (keys) keys.push(key);
        const c = keyInContext(key, kjv);
        const head = c ? `<b>${esc(c.word)}</b>${c.tail ? " " + esc(c.tail) : ""}` : `<b>${esc(key)}</b>`;
        return `<div class="xr-key">"${head}"${alt ? `<span class="xr-alt">or, "${esc(alt)}"</span>` : ""}</div>`;
      }
      let cur = book; // each line starts back in the verse's own book; a named book carries on along the line
      const links = line.split(/\s*;\s*/).map((tok) => {
        let b = cur, c, rest;
        const named = tok.match(/^(.*?[A-Za-z].*?)\s+(\d{1,3}):(.+)$/);
        if (named) { const r = TSK_AB[named[1]] ? { book: TSK_AB[named[1]] } : Refs.extract(named[1] + " " + named[2] + ":1")[0]; if (!r) return ""; b = cur = r.book; c = +named[2]; rest = named[3]; }
        else { const m = tok.match(/^(\d{1,3}):(.+)$/); if (m) { c = +m[1]; rest = m[2]; } else if (ch && /^\d/.test(tok) && cur === book) { c = ch; rest = tok; } else return ""; }
        const vs = parseInt(rest, 10);
        if (!c || !vs || c > Refs.chapters(b)) return "";
        const label = `${Refs.name(b)} ${c}:${rest.replace(/\s+/g, "").replace(/,/g, ", ")}`;
        return `<a class="chip ref" href="#/read/${b}/${c}?v=${vs}">${esc(label)}</a>`;
      }).join("");
      return links ? `<div class="chips xr">${links}</div>` : "";
    }).join("");
  }

  // ---------- commentary ----------
  function comText(t) {
    const linkRef = (s) => Refs.linkify(s, (all, r) => `<a class="ref" href="#/read/${r.book}/${r.ch}${r.vs ? "?v=" + r.vs : ""}">${all}</a>`);
    return String(t || "").split(/\n\s*\n|\n(?=[IVX]+\.\s|\d+\.\s)/).map((p) => p.trim()).filter(Boolean)
      .map((p) => (/^\|.*\|$/.test(p.split("\n")[0]) && p.split("\n").every((l) => /^\|.*\|$/.test(l.trim())) ? comTable(p, linkRef)
        : `<p>${linkRef(esc(p)).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>")}</p>`)).join(""); // **word** = a lead word (Robertson, Utley)
  }
  // A table in the notes is kept as "| a | b |" rows; the first row is its heading row.
  function comTable(p, linkRef) {
    const rows = p.split("\n").map((l) => l.trim().slice(1, -1).split("|").map((c) => c.trim()));
    const cell = (tag, c) => `<${tag}>${linkRef(esc(c))}</${tag}>`;
    return `<div class="com-tbl"><table>${rows.map((r, i) => `<tr>${r.map((c) => cell(i ? "td" : "th", c)).join("")}</tr>`).join("")}</table></div>`;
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
      <summary><span><span class="nm">${esc(c.short || c.title)}</span><span class="tg">${c.kind ? `<b>${esc(c.kind)}</b> · ` : ""}${esc([c.author, c.tradition].filter(Boolean).join(", "))}</span></span><span class="faint tiny">${plural(c.entries.length, "entry", "entries")}</span></summary>
      ${c.entries.map((e) => comEntry(e)).join("")}</details>`).join("");
  }

  const kindHtml = (c) => (c.kind ? `<div class="ckind"><span class="ckind-k">${esc(c.kind)}</span>${c.about ? ` ${esc(c.about)}` : ""}</div>` : "");
  async function viewLibrary() {
    chrome("read", { left: backBtn("#/books"), mid: "Commentaries" });
    const d = await api("/library");
    const have = Object.fromEntries(d.commentaries.map((c) => [c.slug, c]));
    const job = d.job;
    const running = job && !job.finishedAt;
    const jobHtml = job ? `<div class="card ${job.error ? "warn" : "soft"}"><b>${running ? "Importing" : job.error ? "Import stopped" : "Imported"} ${esc(job.title)}</b>
      <div class="small muted">${job.done} of ${job.books || "?"} books${job.book && running ? " (now " + esc(job.book) + ")" : ""}, ${job.chapters} chapters, ${job.entries} entries${job.error ? ". " + esc(job.error) : ""}</div></div>` : "";
    const rows = d.catalog.map((c) => {
      const h = have[c.slug], inLib = h && h.entries;
      return `<div class="item"><div class="row between" style="flex-wrap:nowrap;align-items:flex-start"><div><div class="t">${esc(c.title)}</div>
        ${kindHtml(c)}
        <div class="m">${dots([esc(c.author), esc(c.year), `<span class="k">${esc(c.tradition)}</span>`])}</div>
        <div class="m">${inLib ? `In your library: ${h.books} books, ${h.entries.toLocaleString()} entries` : "Not imported"}</div></div>
        <div class="row" style="gap:6px;flex-wrap:nowrap">${inLib ? `<button class="btn" data-del="${esc(c.slug)}" ${running ? "disabled" : ""}>Remove</button>` : ""}<button class="btn ${inLib ? "" : "primary"}" data-imp="${esc(c.slug)}" ${running ? "disabled" : ""}>${inLib ? "Update" : "Import"}</button></div></div></div>`;
    }).join("");
    const own = d.commentaries.filter((c) => !d.catalog.some((x) => x.slug === c.slug));
    $app.innerHTML = `<h1>Commentaries</h1>
      <p class="muted small">Each verse's study panel shows what these say, side by side. Importing a whole-Bible commentary takes a few minutes; you can keep reading meanwhile.</p>
      ${jobHtml}<h2>Free commentaries</h2><div class="list">${rows}</div>
      <h2>Added by hand</h2>${own.length ? `<div class="list">${own.map((c) => `<div class="item"><div class="row between" style="flex-wrap:nowrap;align-items:flex-start"><div><div class="t">${esc(c.title)}</div>${kindHtml(c)}<div class="m">${dots([esc(c.author), esc(c.year), `${c.books} books, ${c.entries.toLocaleString()} entries`])}</div></div><button class="btn" data-del="${esc(c.slug)}" data-own="1" ${running ? "disabled" : ""}>Remove</button></div></div>`).join("")}</div>`
        : `<p class="muted small">Commentaries you own (MacArthur, Bible Knowledge Commentary and others) can be added from PDFs or photos. They stay private in your database.</p>`}
      <p class="attr">Free commentaries come from the Free Use Bible API (bible.helloao.org), which publishes public-domain and openly licensed works.</p>`;
    $app.querySelectorAll("[data-imp]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await api("/library/import/" + b.dataset.imp, { method: "POST" }); toast("Import started"); } catch (e) { toast(e.message); }
      cache.clear();
      viewLibrary();
    }));
    $app.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
      const c = d.commentaries.find((x) => x.slug === b.dataset.del);
      const again = b.dataset.own ? "It was loaded by hand, so getting it back means loading it again with Claude." : "You can import it again later.";
      if (!confirm(`Remove ${c ? c.title : "this commentary"} from your library? ${again}`)) return;
      b.disabled = true;
      try { await api("/commentaries/" + b.dataset.del, { method: "DELETE" }); toast("Removed"); } catch (e) { toast(e.message); }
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
      <div class="gl">${esc(e.gloss)}</div><div class="faint small">${esc(e.strongs ? "Strong's " + e.strongs.num : e.strong)}, ${rtl ? "Hebrew" : "Greek"}</div>
      ${e.strongs ? `<div class="wsec"><div class="wsec-h">Meaning</div><p class="wmean">${esc(cap(e.strongs.def))}</p>${e.strongs.from ? `<p class="wsub">${strongLinks(cap(e.strongs.from))}</p>` : ""}${e.strongs.kjv ? `<p class="wsub">Translated in the KJV as: ${esc(kjvList(e.strongs.kjv))}</p>` : ""}</div>` : ""}</div>
      <div class="wsec-h" style="margin-top:18px">${rtl ? "Hebrew lexicon entry" : "Lexicon entry (Abbott-Smith)"}</div>
      <div class="lexdef open" style="margin-top:6px">${lexRefs(unabbr(lexHtml(e.definition)))}</div>
      <h2>Used in ${plural(e.uses, "verse")}</h2>${html}
      <p class="attr">Lexicon and word data from STEPBible.org (Tyndale House, Cambridge), CC BY 4.0. Strong's definitions (1890, public domain) from the Open Scriptures edition, CC BY-SA.</p>`;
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
      if (c) body += `<h2 id="fgc-${catKey(c)}">${esc(c)}</h2>`;
      body += `<div class="list">${items.map((i) => `<a class="item" href="#/fg/${sec.id}/${i.id}"><div class="t">${esc(sec.id === "objections" ? `“${i.title}”` : i.title)}</div>${i.summary ? `<div class="s">${fgInline(i.summary.replace(/\[\[|\]\]/g, ""))}</div>` : ""}</a>`).join("")}</div>`;
    }
    $app.innerHTML = `<h1>Field Guide</h1>
      <p class="muted small">Your evangelism guide, read-only here; changes made in the Field Guide show up within half an hour.${FG_SITE ? ` <a target="_blank" rel="noopener" href="${esc(FG_SITE)}">Open it</a>` : ""}</p>
      <div class="seg">${d.sections.map((s) => `<a class="${s.id === sec.id ? "on" : ""}" href="#/fg?s=${s.id}">${esc(s.title)}</a>`).join("")}</div>
      ${sec.categories.length > 1 ? `<div class="jump">${sec.categories.filter((c) => sec.items.some((i) => i.category === c)).map((c) => `<a href="#" data-jump="fgc-${catKey(c)}">${esc(c)} <span class="n">${sec.items.filter((i) => i.category === c).length}</span></a>`).join("")}</div>` : ""}${body}`;
    bindJump($app);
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
    // Sections: headings, or paragraphs that open with a bold "Heading:" (the Field Guide's convention).
    const hs = [...$app.querySelectorAll(".fg-sec h3, .fg-sec p")].filter((el) => el.tagName === "H3"
      || (el.firstChild && el.firstChild.nodeName === "B" && /:\s*$/.test(el.firstChild.textContent) && el.firstChild.textContent.length < 50));
    if (hs.length >= 3) {
      hs.forEach((h, i) => (h.id = "fgs-" + i));
      const after = $app.querySelector(".seg") || $app.querySelector("h1");
      after.insertAdjacentHTML("afterend", `<div class="jump sections">${hs.map((h, i) => `<a href="#" data-jump="fgs-${i}">${esc((h.tagName === "H3" ? h.textContent : h.firstChild.textContent).trim().replace(/:$/, ""))}</a>`).join("")}</div>`);
      bindJump($app);
    }
    bindVerseButtons(V);
  }

  // ---------- router ----------
  async function route() {
    const h = location.hash.replace(/^#/, "") || "/";
    const [p, query] = h.split("?");
    const params = new URLSearchParams(query || "");
    const parts = p.split("/").filter(Boolean);
    // A link to a verse in the chapter already on screen: no rebuild, just show the verse.
    if (parts[0] === "read" && RD && RD.book === +parts[1] && RD.ch === +parts[2] && !params.get("tab") && document.getElementById("scripture")) {
      const v = +params.get("v") || 0, el = v && document.getElementById("v" + v);
      document.querySelectorAll(".bv.focus").forEach((x) => x.classList.remove("focus"));
      if (!el) { closePanel(); return; }
      el.classList.add("focus");
      const r = el.getClientRects()[0];
      if (r.top < 70 || r.bottom > innerHeight - 40) el.scrollIntoView({ block: "center" });
      if (params.get("open") !== "0") openVerse(RD.book, RD.ch, v); else closePanel();
      comTo(v);
      return;
    }
    // Old "+" links: start the study from the chapter being read (before RD is cleared below).
    if (parts[0] === "new") { location.replace(RD ? `#/read/${RD.book}/${RD.ch}` : "#/notes"); return newStudy(params.get("passage") || ""); }
    clearTimeout(posT); savePos(); // keep the place in the chapter being left
    closePanel();
    if (parts[0] !== "read" && parts[0] !== "doc") window.scrollTo(0, 0);
    SEQ++; ROUTING++;
    $app.ontouchstart = $app.ontouchend = null;
    if (parts[0] !== "read" && parts[0] !== "doc") RD = null;
    if (!RD) deskClass();
    if (!wide() && parts[0] !== "doc" && DK.doc) { DK.hidden = true; deskClass(); }
    try {
      if (!parts.length || parts[0] === "search") return await viewSearch(params);
      if (parts[0] === "doc") return await viewDoc(+parts[1], params);
      if (parts[0] === "note" || parts[0] === "study" || parts[0] === "edit") { location.replace("#/notes"); return; }
      if (parts[0] === "notes" && parts[1] === "book") return await viewBookStudies(+parts[2]);
      if (parts[0] === "notes") return await viewStudies(params);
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
    } finally { ROUTING--; }
  }

  // While reading, the side rail (the tab bar on a phone) fades away as you scroll down, so the text has
  // the whole width. The top bar stays, with the chapter tabs stuck under it. Scrolling up, reaching the end, or moving the
  // pointer to the left edge brings them back.
  let lastY = 0;
  const wideRail = matchMedia("(min-width: 760px)");
  const calm = (on) => { const bc = document.body.classList; if (bc.contains("calm") !== !!on) { keepPlace(() => bc.toggle("calm", !!on)); lastY = scrollY; } if (!on) bc.remove("peek", "up"); };
  window.addEventListener("scroll", () => {
    const y = scrollY, d = y - lastY;
    if (Math.abs(d) < 6) return;
    lastY = y;
    const reading = (/^#\/read\//.test(location.hash) || (/^#\/doc\//.test(location.hash) && !!document.getElementById("scripture"))) && !document.body.classList.contains("panel-open");
    const atEnd = innerHeight + y >= document.documentElement.scrollHeight - 40;
    const bc = document.body.classList;
    if (!reading || y <= 80) return calm(false);
    // At the end of the chapter the bars come back, but on a wide screen not the side rail: it would narrow the
    // text, change the page's height and start a loop of jumping that keeps you from reaching the bottom.
    if (atEnd) { if (wideRail.matches && bc.contains("calm")) bc.add("up"); else calm(false); return; }
    if (d > 0) { calm(true); bc.remove("up"); return; }
    // Scrolling back up: on a phone the bars return. On a wide screen only the top bar does, over the text;
    // the side rail stays away (it would push the text sideways) until the top of the page or the left edge.
    if (wideRail.matches && bc.contains("calm")) bc.add("up"); else calm(false);
  }, { passive: true });
  // With a mouse or trackpad, the bars peek back over the text only when the pointer reaches the very edge of
  // the screen, and they lie on top of the text, so nothing moves under the pointer.
  document.addEventListener("mousemove", (e) => {
    const bc = document.body.classList;
    if (!bc.contains("calm")) return bc.remove("peek");
    if (e.clientX < 6 || e.clientY < 6) bc.add("peek");
    else if (bc.contains("peek") && e.clientX > 110 && e.clientY > 70) bc.remove("peek");
  }, { passive: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") calm(false); });

  applySettings();
  window.addEventListener("hashchange", () => { calm(false); lastY = 0; route(); });
  fetch("/api/me", { credentials: "same-origin" }).then((r) => r.json()).then((me) => {
    if (!me.signedIn) return showLogin();
    onlineState();
    setTimeout(() => { flushDrafts().catch(() => {}); sendPending(); }, 1500);
    setTimeout(() => keepLibrary(), 6000);
    // Reopen the study that was open last time (tucked away on a phone).
    const side = load("bn-side", null);
    // The panes take their place before the first chapter is drawn, so the page doesn't change shape as it loads.
    const open = load("bn-desk", null);
    if (wide() && (side || load("bn-com", 0))) { DK.com = true; DK.front = open ? "doc" : "com"; if (!side) drawCom(); }
    if (side && wide()) openSide(side.id, null, { restore: true }).catch(() => { forget("bn-side"); if (DK.com) drawCom(); });
    if (open && !/^#\/doc\//.test(location.hash)) openDesk(open.id).then(() => { if (!wide()) { DK.hidden = true; deskClass(); } }).catch(() => forget("bn-desk"));
    // Open where you left off, like a Bible on the nightstand.
    if (!location.hash || location.hash === "#" || location.hash === "#/") { const l = lastRead(); if (l && !sessionStorage.getItem("bn-opened")) { sessionStorage.setItem("bn-opened", "1"); location.replace(`#/read/${l.book}/${l.ch}`); return route(); } }
    route();
  }).catch(() => { $app.innerHTML = '<div class="empty">Cannot reach the server.</div>'; });
})();
