// Darash document editor: a page you type on, like a word processor, stored as light Markdown.
//   ## Section heading      (gold rule; the verses in it file the section under those verses)
//   ### Sub-heading
//   > Verse box             (gold box)
//   - Bullet
//   **Application:** ...    (teal box; also Apply: and Pray:)
//   **bold**, *italic*
// toHtml() turns the Markdown into editable blocks; toMarkdown() reads them back.
(function (root) {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const APP = /^\*\*(Application|Apply|Pray)\b[^*]*\*\*/i;

  // A backslash keeps a character literal: \* is an asterisk, and \# \- \> at the start of a line are plain text.
  function inline(s) {
    const lit = [];
    const t = String(s == null ? "" : s).replace(/\\([*#>\-\\])/g, (m, c) => "\u0000" + (lit.push(c) - 1) + "\u0001");
    return esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>")
      .replace(/\u0000(\d+)\u0001/g, (m, i) => esc(lit[+i]));
  }

  function toHtml(md) {
    const out = [];
    let para = [], list = null, quote = null;
    const flush = () => {
      if (para.length) out.push(`<p${APP.test(para[0]) ? ' class="app"' : ""}>${para.map(inline).join("<br>")}</p>`);
      if (list) out.push("<ul>" + list.map((l) => `<li>${inline(l) || "<br>"}</li>`).join("") + "</ul>");
      if (quote) out.push(`<blockquote>${quote.map(inline).join("<br>")}</blockquote>`);
      para = []; list = null; quote = null;
    };
    for (const raw of String(md || "").split(/\r?\n/)) {
      const t = raw.trim();
      let m;
      if (!t) { flush(); continue; }
      if ((m = t.match(/^##\s+(.*)$/)) && !/^###/.test(t)) { flush(); out.push(`<h2>${inline(m[1])}</h2>`); continue; }
      if ((m = t.match(/^#{1,4}\s+(.*)$/))) { flush(); out.push(`<h3>${inline(m[1])}</h3>`); continue; }
      if ((m = t.match(/^>\s?(.*)$/))) { if (!quote) flush(); (quote = quote || []).push(m[1]); continue; }
      if ((m = t.match(/^[-*]\s+(.*)$/))) { if (!list) flush(); (list = list || []).push(m[1]); continue; }
      if (list || quote) flush();
      para.push(t);
    }
    flush();
    return out.join("") || "<p><br></p>";
  }

  // Inline Markdown from a node's children.
  function inl(node) {
    let s = "";
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { s += c.nodeValue.replace(/\u00a0/g, " ").replace(/[*\\]/g, "\\$&"); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName;
      if (tag === "BR") { s += "\n"; continue; }
      if (tag === "UL" || tag === "OL") continue; // a list inside a list item is written out after it
      if (/^(P|DIV|LI|BLOCKQUOTE|H[1-6])$/.test(tag) && s && !/\s$/.test(s)) s += " ";
      const inner = inl(c);
      const weight = c.style && (c.style.fontWeight === "bold" || +c.style.fontWeight >= 600);
      const ital = c.style && c.style.fontStyle === "italic";
      if (tag === "B" || tag === "STRONG" || weight) s += wrap(inner, "**");
      else if (tag === "I" || tag === "EM" || ital) s += wrap(inner, "*");
      else s += inner;
    }
    return s;
  }
  // "**word **" -> "**word** " (Markdown marks must hug the text).
  function wrap(t, mark) {
    if (t.includes("\n")) return t.split("\n").map((l) => wrap(l, mark)).join("\n"); // marks can't cross a line break
    if (!t.trim()) return t;
    const lead = t.match(/^\s*/)[0], trail = t.match(/\s*$/)[0];
    return lead + mark + t.trim() + mark + trail;
  }
  const lines = (s) => s.split("\n").map((l) => l.replace(/\s+$/, "")).filter((l, i, a) => l.trim() || (i > 0 && i < a.length - 1));
  // A paragraph line that starts like a heading, bullet or verse box is marked as plain text.
  const guard = (l) => l.replace(/^(#{1,4}\s|[-*]\s|>)/, "\\$1");
  const tidy = (s) => s.replace(/\*\*\*\*/g, "").replace(/[ \t]+/g, " ").trim();

  const BLOCK = /^(P|DIV|H[1-6]|UL|OL|BLOCKQUOTE)$/;
  function toMarkdown(rootEl) {
    const blocks = [];
    const block = (el) => {
      const tag = el.nodeType === 1 ? el.tagName : "#text";
      if (tag === "#text") { const t = tidy(el.nodeValue || ""); if (t) blocks.push(t); return; }
      if (tag === "H1" || tag === "H2") { const t = tidy(inl(el).replace(/\n/g, " ")); if (t) blocks.push("## " + t); return; }
      if (/^H[3-6]$/.test(tag)) { const t = tidy(inl(el).replace(/\n/g, " ")); if (t) blocks.push("### " + t); return; }
      if (tag === "BLOCKQUOTE") {
        const parts = [];
        const kids = [...el.childNodes].some((c) => c.nodeType === 1 && /^(P|DIV)$/.test(c.tagName));
        if (kids) for (const c of el.childNodes) parts.push(c.nodeType === 1 ? inl(c) : c.nodeValue || "");
        else parts.push(inl(el));
        const ls = lines(parts.join("\n")).map(tidy).filter(Boolean);
        if (ls.length) blocks.push(ls.map((l) => "> " + l).join("\n"));
        return;
      }
      if (tag === "UL" || tag === "OL") {
        // Nested lists are kept as items of their own (the stored format has one level).
        const items = [];
        const walk = (list) => [...list.children].filter((c) => c.tagName === "LI").forEach((li) => {
          items.push(tidy(inl(li).replace(/\n/g, " ")));
          li.querySelectorAll(":scope > ul, :scope > ol").forEach(walk);
        });
        walk(el);
        items.splice(0, items.length, ...items.filter(Boolean));
        if (items.length) blocks.push(items.map((t) => "- " + t).join("\n"));
        return;
      }
      // A paragraph holding blocks (browsers nest lists in paragraphs): text runs become paragraphs of their own.
      if ((tag === "DIV" || tag === "P") && [...el.children].some((c) => BLOCK.test(c.tagName))) {
        let run = document.createElement(tag);
        if (el.classList.contains("app")) run.className = "app";
        const flushRun = () => { if (run.childNodes.length) block(run); run = document.createElement(tag); };
        for (const c of [...el.childNodes]) {
          if (c.nodeType === 1 && BLOCK.test(c.tagName)) { flushRun(); block(c); } else run.appendChild(c.cloneNode(true));
        }
        flushRun();
        return;
      }
      if (tag === "HR") return;
      // P, DIV and anything else: a paragraph. A teal box must start with its label.
      let t = lines(inl(el)).map(tidy).map(guard).join("\n").trim();
      if (!t) return;
      if (!APP.test(t) && /^(Application|Apply|Pray):\s/i.test(t)) t = t.replace(/^(\w+):/, "**$1:**");
      else if (el.classList && el.classList.contains("app") && !APP.test(t)) t = "**Application:** " + t;
      blocks.push(t);
    };
    [...rootEl.childNodes].forEach(block);
    return blocks.join("\n\n");
  }

  // ---------- editing behavior ----------
  function attach(el, opts = {}) {
    el.contentEditable = "true";
    el.spellcheck = true;
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (e) { /* Safari makes divs: fine */ }
    let saved = null;
    const inside = (n) => n && (n === el || el.contains(n));
    document.addEventListener("selectionchange", () => {
      const s = getSelection();
      if (s.rangeCount && inside(s.anchorNode)) saved = s.getRangeAt(0).cloneRange();
    });
    const changed = () => opts.onChange && opts.onChange();

    const blockOf = (n) => {
      while (n && n !== el) { if (n.nodeType === 1 && /^(P|DIV|H[1-6]|LI|BLOCKQUOTE)$/.test(n.tagName) && n.parentNode && (n.parentNode === el || n.tagName === "LI")) return n; n = n.parentNode; }
      return null;
    };
    const current = () => { const s = getSelection(); return s.rangeCount && inside(s.anchorNode) ? blockOf(s.anchorNode) : null; };
    function restore() {
      el.focus({ preventScroll: true });
      if (saved && inside(saved.startContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(saved); }
      else { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    }

    // Browsers sometimes nest a list inside a paragraph; lift such blocks to the top level, keeping the cursor.
    function normalize() {
      const bad = [...el.children].filter((c) => /^(P|DIV)$/.test(c.tagName) && [...c.children].some((k) => BLOCK.test(k.tagName)));
      if (!bad.length) return;
      const sel = getSelection(), at = sel.rangeCount ? [sel.anchorNode, sel.anchorOffset] : null;
      for (const p of bad) {
        let run = null;
        for (const c of [...p.childNodes]) {
          if (c.nodeType === 1 && BLOCK.test(c.tagName)) { run = null; p.before(c); }
          else { if (!run) { run = document.createElement("p"); p.before(run); } run.appendChild(c); }
        }
        p.remove();
      }
      [...el.children].forEach((c) => { if (c.tagName === "P" && !c.textContent.trim() && !c.querySelector("br") && c !== el.lastElementChild) c.remove(); });
      if (at && at[0] && el.contains(at[0])) { const r = document.createRange(); r.setStart(at[0], Math.min(at[1], at[0].nodeType === 3 ? at[0].length : at[0].childNodes.length)); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
    }

    function format(kind) {
      restore();
      const b = current();
      const tag = b && b.tagName;
      if (kind === "list") { document.execCommand("insertUnorderedList"); normalize(); changed(); return; }
      if (tag === "LI" && kind !== "list") document.execCommand("insertUnorderedList"); // leave the list first
      const now = current();
      if (kind === "app") {
        if (now && now.tagName !== "P" && now.tagName !== "DIV") document.execCommand("formatBlock", false, "p");
        const p = current();
        if (p) {
          const on = !p.classList.contains("app");
          p.classList.toggle("app", on);
          if (on && !/^(Application|Apply|Pray)\b/i.test(p.textContent.trim())) {
            p.insertAdjacentHTML("afterbegin", "<b>Application:</b> ");
          }
        }
        changed(); return;
      }
      const want = { h2: "h2", h3: "h3", p: "p", quote: "blockquote" }[kind];
      if (now && now.tagName.toLowerCase() === want && kind !== "p") document.execCommand("formatBlock", false, "p");
      else document.execCommand("formatBlock", false, want);
      const after = current();
      if (after && after.classList) after.classList.remove("app");
      changed();
    }

    function insertHtml(html) {
      restore();
      document.execCommand("insertHTML", false, html);
      changed();
    }
    // A verse box as its own block after the current one.
    function insertBlock(html) {
      restore();
      const b = current();
      const top = b && b.tagName === "LI" ? b.closest("ul,ol") : b;
      const tmp = document.createElement("div");
      tmp.innerHTML = html + "<p><br></p>";
      const nodes = [...tmp.childNodes];
      if (top && top.parentNode === el) { let at = top; for (const n of nodes) { at.after(n); at = n; } }
      else nodes.forEach((n) => el.appendChild(n));
      const last = nodes[nodes.length - 1];
      const r = document.createRange(); r.setStart(last, 0); r.collapse(true);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      saved = r.cloneRange();
      last.scrollIntoView({ block: "nearest" });
      changed();
    }

    el.addEventListener("input", changed);
    // Type "## ", "### ", "- ", "> " at the start of a line to format it.
    el.addEventListener("keyup", (e) => {
      if (e.key === "Enter") { normalize(); return; }
      if (e.key !== " ") return;
      const b = current();
      if (!b || !/^(P|DIV)$/.test(b.tagName)) return;
      if (/^(Application|Apply|Pray):\s$/i.test(b.textContent.replace(/\u00a0/g, " ")) && !b.classList.contains("app")) {
        const label = b.textContent.trim();
        b.innerHTML = `<b>${esc(label)}</b>&nbsp;`;
        b.classList.add("app");
        const r = document.createRange(); r.selectNodeContents(b); r.collapse(false);
        const s = getSelection(); s.removeAllRanges(); s.addRange(r); saved = r.cloneRange();
        changed(); return;
      }
      const m = b.textContent.match(/^(#{1,3}|[-*]|>)\s/);
      if (!m) return;
      const tn = (function first(n) { if (n.nodeType === 3) return n; for (const c of n.childNodes) { const f = first(c); if (f) return f; } return null; })(b);
      if (!tn || !tn.nodeValue.startsWith(m[0].replace(/\s$/, ""))) return;
      tn.nodeValue = tn.nodeValue.slice(m[0].length).replace(/^\u00a0/, "");
      if (!b.textContent) b.innerHTML = "<br>";
      const r = document.createRange(); r.setStart(b, 0); r.collapse(true);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      saved = r.cloneRange();
      format(m[1] === "##" ? "h2" : m[1][0] === "#" ? "h3" : m[1] === ">" ? "quote" : "list");
    });
    el.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.altKey && /^Digit[0-3]$/.test(e.code)) {
        e.preventDefault();
        format({ Digit0: "p", Digit1: "h2", Digit2: "h2", Digit3: "h3" }[e.code]);
      } else if (mod && e.shiftKey && e.code === "Digit8") { e.preventDefault(); format("list"); }
      else if (mod && e.shiftKey && e.code === "Period") { e.preventDefault(); format("quote"); }
      else if (mod && e.shiftKey && e.code === "KeyA") { e.preventDefault(); format("app"); }
      else if (e.key === "Enter" && !e.shiftKey) {
        // Enter at the end of a heading or verse box starts a plain paragraph.
        const b = current();
        if (b && /^(H2|H3|BLOCKQUOTE)$/.test(b.tagName)) {
          const s = getSelection(), r = s.getRangeAt(0).cloneRange();
          r.selectNodeContents(b); r.setStart(s.anchorNode, s.anchorOffset);
          if (!r.toString().trim()) {
            e.preventDefault();
            const p = document.createElement("p"); p.innerHTML = "<br>"; b.after(p);
            const rr = document.createRange(); rr.setStart(p, 0); rr.collapse(true); s.removeAllRanges(); s.addRange(rr);
            changed();
          }
        }
      }
    });
    // Paste as plain text (formatting from other apps would not survive the round trip anyway).
    el.addEventListener("paste", (e) => {
      const t = e.clipboardData && e.clipboardData.getData("text/plain");
      if (t == null) return;
      e.preventDefault();
      if (/\n/.test(t)) insertHtml(toHtml(t)); else document.execCommand("insertText", false, t);
    });

    return {
      format, insertHtml, insertBlock, restore,
      markdown: () => toMarkdown(el),
      set: (md) => { el.innerHTML = toHtml(md); },
      block: current,
    };
  }

  root.DocEditor = { toHtml, toMarkdown, attach, inline, esc };
})(typeof window !== "undefined" ? window : globalThis);
