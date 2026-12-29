# Parse Bob Utley's chapter pages (freebiblecommentary.org) into Darash commentary entries.
# Usage: python3 -I utley_parse.py pagesdir out.json
import re, os, sys, json, html
NAMES = ["GENESIS","EXODUS","LEVITICUS","NUMBERS","DEUTERONOMY","JOSHUA","JUDGES","RUTH","1 SAMUEL","2 SAMUEL","1 KINGS","2 KINGS",
 "1 CHRONICLES","2 CHRONICLES","EZRA","NEHEMIAH","ESTHER","JOB","PSALMS","PROVERBS","ECCLESIASTES","SONG OF SONGS","ISAIAH","JEREMIAH",
 "LAMENTATIONS","EZEKIEL","DANIEL","HOSEA","JOEL","AMOS","OBADIAH","JONAH","MICAH","NAHUM","HABAKKUK","ZEPHANIAH","HAGGAI","ZECHARIAH",
 "MALACHI","MATTHEW","MARK","LUKE","JOHN","ACTS","ROMANS","1 CORINTHIANS","2 CORINTHIANS","GALATIANS","EPHESIANS","PHILIPPIANS",
 "COLOSSIANS","1 THESSALONIANS","2 THESSALONIANS","1 TIMOTHY","2 TIMOTHY","TITUS","PHILEMON","HEBREWS","JAMES","1 PETER","2 PETER",
 "1 JOHN","2 JOHN","3 JOHN","JUDE","REVELATION"]
ALIAS = {"PSALM": 19, "SONG OF SOLOMON": 22, "ECCLESIASTES": 21, "I": None}
def book_of(head):
    h = re.sub(r"^III\b", "3", re.sub(r"^II\b", "2", re.sub(r"^I\b", "1", head.upper().strip())))
    best = None
    for i, n in enumerate(NAMES):
        if h.startswith(n) and (best is None or len(n) > len(NAMES[best - 1])): best = i + 1
    if best is None:
        for k, v in ALIAS.items():
            if v and h.startswith(k): best = v
    return best
def clean(fr):
    fr = re.sub(r"<sup>.*?</sup>", "", fr, flags=re.S)
    fr = re.sub(r"\s+", " ", fr)
    fr = re.sub(r"<br\s*/?>", "\n", fr)
    fr = re.sub(r"<(b|strong)>(.*?)</\1>", lambda m: "**" + re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", m.group(2))).replace("\u25a3", "")).strip() + "**", fr, flags=re.S)
    fr = fr.replace("****", "")
    fr = html.unescape(re.sub(r"<[^>]+>", "", fr)).replace("\u25a3", "").replace("\xa0", " ").replace("\u2003", " ").replace("\u2002", " ")
    return "\n".join(re.sub(r"[ \t\r]+", " ", l).strip() for l in fr.split("\n")).strip()
def blocks(s):
    # top-level <p>, <ol>/<ul> and <table> blocks, in order
    out, i = [], 0
    pat = re.compile(r"<(p|ol|ul|table)\b[^>]*>", re.I)
    while True:
        m = pat.search(s, i)
        if not m: break
        tag = m.group(1).lower(); depth, j = 1, m.end()
        if tag == "p":  # paragraphs don't nest; an unclosed one ends where the next block starts
            e = re.compile(r"</p>|<(?:p|ol|ul|table|h\d)\b", re.I).search(s, j)
            j2 = e.start() if e else len(s)
            out.append((tag, m.group(0), s[m.end():j2])); i = e.end() if e and e.group(0).lower() == "</p>" else j2
            continue
        opn, cls = re.compile(r"<%s\b" % tag, re.I), re.compile(r"</%s>" % tag, re.I)
        while depth:
            a, b = opn.search(s, j), cls.search(s, j)
            if not b: j = len(s); break
            if a and a.start() < b.start(): depth += 1; j = a.end()
            else: depth -= 1; j = b.end()
        out.append((tag, m.group(0), s[m.end():j])); i = j
    return out
def lst(fr, lvl=0):
    items = re.findall(r"<li\b[^>]*>(.*?)(?=<li\b|</ol>|</ul>|$)", fr, flags=re.S)
    return "\n".join("  " * lvl + "- " + clean(it).replace("\n", " ") for it in items if clean(it))
def table(fr):
    rows = []
    for r in re.findall(r"<tr\b[^>]*>(.*?)</tr>", fr, flags=re.S):
        cells = [clean(c).replace("\n", " ").replace("|", "/") for c in re.findall(r"<td\b[^>]*>(.*?)</td>", r, flags=re.S)]
        if any(cells): rows.append(cells)
    if not rows: return ""
    w = max(len(r) for r in rows); rows = [r + [""] * (w - len(r)) for r in rows]
    return "\n".join("| " + " | ".join(r) + " |" for r in rows)
SKIP = re.compile(r"^(- First paragraph|\*?\s?Although they are not inspired, paragraph divisions|Note that all technical terms and abbreviations|In every chapter we must read the Bible first|\"Bible Interpretation Seminar\"|This is a study guide|Read the chapter in one sitting|These discussion questions|READING CYCLE|FOLLOWING THE ORIGINAL|SPECIAL TOPIC|NASB \(UPDATED\) TEXT|Compare your subject divisions|Paragraphs are not inspired|Every paragraph has one|1\. First paragraph|2\. Second paragraph|3\. Third paragraph|4\. Etc\.)", re.I)
out = {}; stats = {"pages": 0, "skipped": 0}
for f in sorted(os.listdir(sys.argv[1])):
    s = open(os.path.join(sys.argv[1], f), encoding="latin1").read()
    try: s = s.encode("latin1").decode("utf-8")
    except UnicodeDecodeError: pass
    hm = re.search(r'class="SectionHeader[^"]*"[^>]*>(.*?)</p>', s, flags=re.S) or re.search(r'<h1\b[^>]*>(.*?)</h1>', s, flags=re.S)
    head = clean(hm.group(1)) if hm else ""
    bk = book_of(head)
    if not bk or head.upper().startswith("INTRODUCTION"): stats["skipped"] += 1; continue
    rest = re.sub(r"^(?:[123]|I{1,3})\s+", "", head.upper().strip())  # drop the number in "2 JOHN"
    cm = re.search(r"(\d+)", rest)
    ch0 = int(cm.group(1)) if cm else 1; stats["pages"] += 1
    body = s[hm.end():]
    body = body[: body.rfind('class="CenterContents"')] if 'class="CenterContents"' in body else body
    tbl_end = body.find("</table>") if 'ParDivTabBorder' in body[:3000] else -1
    if tbl_end >= 0: body = body[tbl_end + 8:]
    ents, cur, mode = [], None, "intro"
    intro, questions = [], []
    for tag, open_, inner in blocks(body):
        cls = (re.search(r'class="([^"]*)"', open_) or [None, ""])[1]
        if "BibleTextBox" in cls: continue
        txt = lst(inner) if tag in ("ol", "ul") else table(inner) if tag == "table" else clean(inner)
        if not txt or SKIP.match(txt.lstrip("*")): continue
        up = txt.strip("* ").upper()
        if up.startswith("WORD AND PHRASE STUDY"): mode = "words"; continue
        if up.startswith("DISCUSSION QUESTIONS"): mode = "q"; continue
        if up.startswith("CONTEXTUAL INSIGHTS"): continue
        if mode == "q": questions.append(txt); continue
        m = re.match(r"^\*\*(?:[1-3]?\s?[A-Z][a-z]+\.?\s+)?(\d+):(\d+)(?:-(\d+))?\s*(.*?)\*\*\s*(.*)$", txt, flags=re.S)
        if not m:  # one-chapter books: "v. 1" or "vv. 1-3"
            m2 = re.match(r"^\*\*vv?\.\s*(\d+)(?:-(\d+))?\s*(.*?)\*\*\s*(.*)$", txt, flags=re.S)
            if m2:
                class M:
                    def __init__(s, g): s.g = g
                    def group(s, i): return s.g[i]
                m = M({1: "1", 2: m2.group(1), 3: m2.group(2), 4: m2.group(3), 5: m2.group(4)})
        if mode == "words" and m:
            c, v, ve = int(m.group(1)), int(m.group(2)), int(m.group(3)) if m.group(3) else None
            lead = m.group(4).strip()
            cur = {"chapter": c, "vs": v, "ve": ve, "paras": [("**" + lead + "** " if lead else "") + m.group(5).strip()]}
            ents.append(cur); continue
        if mode == "words" and cur: cur["paras"].append(txt)
        elif mode in ("intro",): intro.append(txt)
        elif mode == "words": intro.append(txt)
    E = out.setdefault(bk, [])
    if intro: E.append({"chapter": ch0, "vs": None, "ve": None, "heading": "Context", "body": "\n\n".join(intro)})
    for e in ents: E.append({"chapter": e["chapter"], "vs": e["vs"], "ve": e["ve"] if e["ve"] and e["ve"] != e["vs"] else None, "heading": "", "body": "\n\n".join(p for p in e["paras"] if p.strip())})
    if questions: E.append({"chapter": ch0, "vs": None, "ve": None, "heading": "Discussion questions", "body": "\n\n".join(questions)})
json.dump(out, open(sys.argv[2], "w"), ensure_ascii=False)
print(stats, {k: len(v) for k, v in sorted(out.items())})
