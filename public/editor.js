// Darash document editor: a page you type on, like a word processor, stored as light Markdown.
//   ## Section heading      (gold rule; the verses in it file the section under those verses)
//   ### Sub-heading
//   > Verse box             (gold box)
//   - Bullet               (indent two spaces per level for nested items)
//   1. Numbered item
//   **Application:** ...    (teal box; also Apply: and Pray:)
//   **bold**, *italic*
// toHtml() turns the Markdown into editable blocks; toMarkdown() reads them back.
(function (root) {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const APP = /^\*\*(Application|Apply|Pray)\b[^*]*\*\*/i;

  // A backslash keeps a character literal: \* is an asterisk, and \# \- \> at the start of a line are plain text.
  function inline(s) {
    const lit = [];
    const t = String(s == null ? "" : s).replace(/\\([*#>\-\\.)])/g, (m, c) => "\u0000" + (lit.push(c) - 1) + "\u0001");
    return esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>")
      .replace(/\u0000(\d+)\u0001/g, (m, i) => esc(lit[+i]));
  }

  // A list line: indent (two spaces a level), then "- " or "1. ". Returns { depth, ordered, n, text } or null.
  function listLine(raw) {
    const m = String(raw).replace(/\t/g, "  ").match(/^( *)(?:([-*])|(\d{1,3})[.)])\s+(.*)$/);
    return m ? { depth: Math.floor(m[1].length / 2), ordered: !m[2], n: m[3] ? +m[3] : 1, text: m[4] } : null;
  }
  // Nested <ul>/<ol> from list lines (shared with the read view).
  function listHtml(items, fmt) {
    let html = "";
    const stack = [];
    const open = (it) => { const tag = it.ordered ? "ol" : "ul"; stack.push(tag); html += `<${tag}${it.ordered && it.n !== 1 ? ` start="${it.n}"` : ""}>`; };
    for (const it of items) {
      const d = Math.min(it.depth, stack.length);
      if (!stack.length || d >= stack.length) open(it);
      else {
        while (stack.length > d + 1) html += "</li></" + stack.pop() + ">";
        if (stack[stack.length - 1] !== (it.ordered ? "ol" : "ul")) { html += "</li></" + stack.pop() + ">"; open(it); }
        else html += "</li>";
      }
      html += "<li>" + (fmt(it.text) || "<br>");
    }
    while (stack.length) html += "</li></" + stack.pop() + ">";
    return html;
  }

  function toHtml(md) {
    const out = [];
    let para = [], list = null, quote = null;
    const flush = () => {
      if (para.length) out.push(`<p${APP.test(para[0]) ? ' class="app"' : ""}>${para.map(inline).join("<br>")}</p>`);
      if (list) out.push(listHtml(list, inline));
      if (quote) out.push(`<blockquote>${quote.map(inline).join("<br>")}</blockquote>`);
      para = []; list = null; quote = null;
    };
    for (const raw of String(md || "").split(/\r?\n/)) {
      const t = raw.trim();
      let m;
      if (!t) { flush(); continue; }
      const li = listLine(raw);
      if (li) { if (!list) flush(); (list = list || []).push(li); continue; }
      if ((m = t.match(/^##\s+(.*)$/)) && !/^###/.test(t)) { flush(); out.push(`<h2>${inline(m[1])}</h2>`); continue; }
      if ((m = t.match(/^#{1,4}\s+(.*)$/))) { flush(); out.push(`<h3>${inline(m[1])}</h3>`); continue; }
      if ((m = t.match(/^>\s?(.*)$/))) { if (!quote) flush(); (quote = quote || []).push(m[1]); continue; }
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
  const guard = (l) => l.replace(/^(#{1,4}\s|[-*]\s|>)/, "\\$1").replace(/^(\d{1,3})([.)]\s)/, "$1\\$2");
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
        // Nested lists keep their depth (two spaces a level); numbered lists keep their numbers.
        const out = [];
        const walk = (list, depth) => {
          let n = list.tagName === "OL" ? +(list.getAttribute("start") || 1) : 0;
          for (const c of list.children) {
            if (c.tagName === "LI") {
              const t = tidy(inl(c).replace(/\n/g, " "));
              if (t) out.push("  ".repeat(depth) + (list.tagName === "OL" ? `${n++}. ` : "- ") + t);
              c.querySelectorAll(":scope > ul, :scope > ol").forEach((k) => walk(k, t ? depth + 1 : depth));
            } else if (c.tagName === "UL" || c.tagName === "OL") walk(c, depth + 1); // how browsers indent
          }
        };
        walk(el, 0);
        if (out.length) blocks.push(out.join("\n"));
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
    // One listener for the page; it lets go by itself once this editor is taken off the page.
    const onSel = () => {
      if (!el.isConnected) return document.removeEventListener("selectionchange", onSel);
      const s = getSelection();
      if (s.rangeCount && inside(s.anchorNode)) saved = s.getRangeAt(0).cloneRange();
    };
    document.addEventListener("selectionchange", onSel);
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
      if (kind === "list" || kind === "olist") {
        const ord = kind === "olist", inList = tag === "LI" && b.parentNode.tagName === (ord ? "OL" : "UL");
        if (tag === "LI" && !inList) {
          // Switch this list between bullets and numbers.
          const from = b.parentNode, to = document.createElement(ord ? "ol" : "ul");
          const r0 = getSelection().getRangeAt(0), at = [r0.startContainer, r0.startOffset];
          from.replaceWith(to);
          while (from.firstChild) to.appendChild(from.firstChild);
          if (to.contains(at[0])) caret(at[0], at[1]);
        } else document.execCommand(ord ? "insertOrderedList" : "insertUnorderedList");
        normalize(); changed(); return;
      }
      if (tag === "LI") document.execCommand(b.parentNode.tagName === "OL" ? "insertOrderedList" : "insertUnorderedList"); // leave the list first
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
          // Turning the box off takes away the label it added.
          const lab = p.firstElementChild;
          if (!on && lab && lab.tagName === "B" && p.firstChild === lab && /^Application:$/.test(lab.textContent.trim())) {
            lab.remove();
            if (p.firstChild && p.firstChild.nodeType === 3) p.firstChild.data = p.firstChild.data.replace(/^\s+/, "");
          }
        }
        changed(); return;
      }
      const want = { h2: "h2", h3: "h3", p: "p", quote: "blockquote" }[kind];
      if (now && now.tagName.toLowerCase() === want && kind !== "p") document.execCommand("formatBlock", false, "p");
      else document.execCommand("formatBlock", false, want);
      const after = current();
      if (after && after.classList && after.classList.contains("app")) {
        after.classList.remove("app");
        const lab = after.firstElementChild;
        if (lab && lab.tagName === "B" && after.firstChild === lab && /^Application:$/.test(lab.textContent.trim())) { lab.remove(); if (after.firstChild && after.firstChild.nodeType === 3) after.firstChild.data = after.firstChild.data.replace(/^\s+/, ""); }
      }
      changed();
    }

    // Tab nests a list item under the one above it; Shift+Tab moves it back out.
    function indentItem(li, out) {
      const sel = getSelection(), r0 = sel.rangeCount ? sel.getRangeAt(0) : null;
      const at = r0 && li.contains(r0.startContainer) ? [r0.startContainer, r0.startOffset] : [li, 0];
      const list = li.parentNode;
      if (!out) {
        const prev = li.previousElementSibling;
        if (!prev || prev.tagName !== "LI") return false;
        let sub = [...prev.children].find((c) => c.tagName === "UL" || c.tagName === "OL");
        if (!sub) { sub = document.createElement(list.tagName); prev.appendChild(sub); }
        sub.appendChild(li);
      } else {
        const parentLi = list.parentNode;
        if (!parentLi || parentLi.tagName !== "LI") return false;
        // Items after this one stay under it.
        const rest = [];
        for (let n = li.nextElementSibling; n; n = n.nextElementSibling) rest.push(n);
        if (rest.length) {
          let sub = [...li.children].find((c) => c.tagName === "UL" || c.tagName === "OL");
          if (!sub) { sub = document.createElement(list.tagName); li.appendChild(sub); }
          rest.forEach((n) => sub.appendChild(n));
        }
        parentLi.after(li);
        if (!list.children.length) list.remove();
      }
      caret(at[0], at[1]);
      changed();
      return true;
    }
    function caret(node, off) {
      const r = document.createRange(); r.setStart(node, off); r.collapse(true);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); saved = r.cloneRange();
    }
    // Enter on an empty list item: a nested item moves out a level; a top-level one ends the list.
    function leaveItem(li) {
      if (indentItem(li, true)) return;
      const list = li.parentNode, p = document.createElement("p");
      p.innerHTML = "<br>";
      const rest = [];
      for (let n = li.nextElementSibling; n; n = n.nextElementSibling) rest.push(n);
      list.after(p);
      if (rest.length) { const tail = document.createElement(list.tagName); rest.forEach((n) => tail.appendChild(n)); p.after(tail); }
      li.remove();
      if (!list.children.length) list.remove();
      caret(p, 0);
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
      const m = b.textContent.match(/^(#{1,3}|[-*]|>|1[.)])\s/);
      if (!m) return;
      const tn = (function first(n) { if (n.nodeType === 3) return n; for (const c of n.childNodes) { const f = first(c); if (f) return f; } return null; })(b);
      if (!tn || !tn.nodeValue.startsWith(m[0].replace(/\s$/, ""))) return;
      tn.nodeValue = tn.nodeValue.slice(m[0].length).replace(/^\u00a0/, "");
      if (!b.textContent) b.innerHTML = "<br>";
      const r = document.createRange(); r.setStart(b, 0); r.collapse(true);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      saved = r.cloneRange();
      format(m[1] === "##" ? "h2" : m[1][0] === "#" ? "h3" : m[1] === ">" ? "quote" : m[1][0] === "1" ? "olist" : "list");
    });
    el.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.altKey && /^Digit[0-3]$/.test(e.code)) {
        e.preventDefault();
        format({ Digit0: "p", Digit1: "h2", Digit2: "h2", Digit3: "h3" }[e.code]);
      } else if (mod && e.shiftKey && e.code === "Digit8") { e.preventDefault(); format("list"); }
      else if (mod && e.shiftKey && e.code === "Digit7") { e.preventDefault(); format("olist"); }
      else if (e.key === "Tab" && !mod && !e.altKey) {
        const b = current();
        if (b && b.tagName === "LI") { e.preventDefault(); indentItem(b, e.shiftKey); }
      }
      else if (mod && e.shiftKey && e.code === "Period") { e.preventDefault(); format("quote"); }
      else if (mod && e.shiftKey && e.code === "KeyA") { e.preventDefault(); format("app"); }
      else if (e.key === "Enter" && !e.shiftKey) {
        // Enter at the end of a heading or verse box starts a plain paragraph.
        const b = current();
        if (b && b.tagName === "LI" && !b.textContent.trim() && !b.querySelector("ul,ol")) { e.preventDefault(); leaveItem(b); return; }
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

  root.DocEditor = { toHtml, toMarkdown, attach, inline, esc, listLine, listHtml };
})(typeof window !== "undefined" ? window : globalThis);
