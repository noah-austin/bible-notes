"""Build English-word -> Greek/Hebrew alignment for the Berean Standard Bible (BSB).

Source: the publisher's BSB translation tables (bsb_tables.tsv, public domain), which list every
Hebrew/Aramaic/Greek word with its Strong's number and the BSB English phrase that translates it.
The phrases are matched onto the verse text the app already shows (english/{1..66}.json.gz) and
each Strong's number is resolved to the STEPBible key used by lang/ (e.g. 430 -> "H0430G").

Usage:
  python3 -I build_align.py [--app /home/user/bible-notes] [--tables bsb_tables.tsv] [--out align] [--check]

If the tables file is missing it is downloaded (85 MB) from the pinned GitHub mirror below.

Output: <out>/{1..66}.json.gz, each
  {"<chapter>": {"<verse>": [[start, end, strong, w], ...]}}
    start, end  first and last English word index (0-based, inclusive) in the app's verse text,
                counting words with WORD_RE below (JS: /[\\p{L}\\p{N}]+(?:[’'-][\\p{L}\\p{N}]+)*/gu)
    strong      key into lang/lexicon.json.gz ("G0025", "H0430G"); plain "H1234"/"G1234" if STEPBible has no entry
    w           index of that word in lang/text/<book>.json.gz [chapter][verse] (omitted when not found)
  Entries are in English reading order. Several entries can share a span when one English phrase
  renders more than one original word.
"""
import argparse, csv, difflib, gzip, json, os, re, ssl, sys, unicodedata, urllib.request
from collections import Counter, defaultdict

PIN = "9abba2b2485321e8e686f18505c60389ad59f67c"
URL = f"https://raw.githubusercontent.com/LetsChurch/bsb-enriched/{PIN}/bsb_tables.tsv"
SHA256 = "d9abdcb05493c5f40369b0bdba864c3635ad33a47d1222035c0b638814f077b8"
WORD_RE = re.compile(r"[^\W_]+(?:[’'\-][^\W_]+)*")
LINK = {"-", "vvv", ". . .", ""}  # rows with no English of their own


def words(s):
    return WORD_RE.findall(s)


def download(dest):
    import hashlib
    ca = os.environ.get("SSL_CERT_FILE") or ("/root/.ccr/ca-bundle.crt" if os.path.exists("/root/.ccr/ca-bundle.crt") else None)
    ctx = ssl.create_default_context(cafile=ca) if ca else ssl.create_default_context()
    print("downloading", URL, file=sys.stderr)
    h = hashlib.sha256()
    with urllib.request.urlopen(URL, context=ctx, timeout=120) as r, open(dest + ".part", "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
            f.write(chunk)
    if h.hexdigest() != SHA256:
        sys.exit("bsb_tables.tsv checksum mismatch: " + h.hexdigest())
    os.replace(dest + ".part", dest)


def read_tables(path):
    """Yield (book 1..66, chapter, verse, rows); row = (origSort, strong, phrase, kind, original word)."""
    names = {}
    cur, rows = None, []
    with open(path, encoding="utf-8-sig", newline="") as f:
        r = csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE)
        next(r)
        for row in r:
            row += [""] * (23 - len(row))
            if row[12].strip():
                if cur:
                    yield cur + (rows,)
                m = re.match(r"^(.*) (\d+):(\d+)$", row[12].strip())
                b = names.setdefault(m.group(1), len(names) + 1)
                cur, rows = (b, int(m.group(2)), int(m.group(3))), []
            if cur is None:
                continue
            num, pre = (row[11].strip(), "G") if row[4] == "Greek" else (row[10].strip(), "H")
            if not num.isdigit():
                if not row[18].strip():
                    continue
                num = ""  # a word the tables give no Strong's for (mostly Hebrew preposition + pronoun)
            raw = re.sub(r"<[^>]*>", " ", row[18]).strip()
            kind = raw if raw in LINK else "t"
            phrase = "" if raw in LINK else re.sub(r"[\[\]{}]|\bvvv\b", "", raw)
            sort = float((row[1] if pre == "G" else row[0]) or 0)
            rows.append((sort, (pre + num.zfill(4)) if num else "", phrase, kind, row[5]))
    if cur:
        yield cur + (rows,)
    assert len(names) == 66, len(names)


def cons(s):
    """Bare letters of a Hebrew or Greek word (no points, accents, punctuation), for comparing surface forms."""
    s = unicodedata.normalize("NFD", s).lower().replace("ς", "σ")
    return re.sub(r"[^\u05d0-\u05ea\u03b1-\u03c9]", "", s)


def base(s):
    return re.sub(r"[A-Za-z]$", "", s)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", default=os.path.dirname(here))
    ap.add_argument("--tables", default=os.path.join(here, "bsb_tables.tsv"))
    ap.add_argument("--out", default=os.path.join(os.path.dirname(here), "align"))
    ap.add_argument("--check", action="store_true", help="print spot checks")
    a = ap.parse_args()
    if not os.path.exists(a.tables):
        download(a.tables)
    os.makedirs(a.out, exist_ok=True)
    gz = lambda p: json.load(gzip.open(p, "rt", encoding="utf-8"))
    lex = gz(os.path.join(a.app, "lang", "lexicon.json.gz"))
    # plain Strong's -> most used STEPBible key, for words not found in the same verse
    best = {}
    for k, e in lex.items():
        b = base(k)
        if b not in best or e[4] > lex[best[b]][4]:
            best[b] = k
    for k in lex:
        if k == base(k):
            best[k] = k

    st = Counter()
    by_book = defaultdict(dict)
    for b, c, v, rows in read_tables(a.tables):
        by_book[b][(c, v)] = rows
    samples = {}
    for b in range(1, 67):
        eng = gz(os.path.join(a.app, "english", f"{b}.json.gz"))
        lang = gz(os.path.join(a.app, "lang", "text", f"{b}.json.gz"))
        out = {}
        for c, items in eng.items():
            for it in items:
                if it[0] != "v":
                    continue
                v = it[1]
                st["verses"] += 1
                app = words(it[2])
                st["words"] += len(app)
                rows = by_book[b].get((int(c), v))
                if not rows:
                    st["verses_no_table"] += 1
                    continue
                # table word sequence, each word tagged with its row
                tw, owner = [], []
                for i, (_, _, phrase, _, _) in enumerate(rows):
                    for w in words(phrase):
                        tw.append(w)
                        owner.append(i)
                span = {}
                if tw == app:
                    st["verses_exact"] += 1
                    pairs = [(i, i) for i in range(len(tw))]
                else:
                    sm = difflib.SequenceMatcher(None, [w.lower() for w in tw], [w.lower() for w in app], autojunk=False)
                    pairs = [(x.a + k, x.b + k) for x in sm.get_matching_blocks() for k in range(x.size)]
                for ti, ai in pairs:
                    s = span.setdefault(owner[ti], [ai, ai])
                    s[1] = ai
                # original word index: nth row with a Strong's (in original order) <-> nth word with it in lang/
                lv = (lang.get(c) or {}).get(str(v)) or []
                pos = defaultdict(list)
                for wi, w in enumerate(lv):
                    pos[base(w[3])].append(wi)
                seen = Counter()
                orig = {}
                for i in sorted(range(len(rows)), key=lambda i: rows[i][0]):
                    s = rows[i][1]
                    if s and seen[s] < len(pos[s]):
                        orig[i] = pos[s][seen[s]]
                    seen[s] += 1
                # rows with no Strong's number, or one STEPBible numbers differently (e.g. forms of "I", "to see"):
                # find the same written word among the unused lang/ words
                used = set(orig.values())
                for i, r in enumerate(rows):
                    if i not in orig and r[4]:
                        k = cons(r[4])
                        wi = next((wi for wi, w in enumerate(lv) if wi not in used and cons(w[0]) == k), None) if k else None
                        if wi is not None:
                            orig[i] = wi
                            used.add(wi)
                # link rows share the span of a neighbour: "vvv" the next phrase, ". . ." the previous one
                for i, (_, _, _, kind, _) in enumerate(rows):
                    if kind == "vvv":
                        j = next((j for j in range(i + 1, len(rows)) if rows[j][3] == "t"), None)
                    elif kind == ". . .":
                        j = next((j for j in range(i - 1, -1, -1) if rows[j][3] == "t"), None)
                    else:
                        continue
                    if j is not None and j in span:
                        span[i] = list(span[j])
                ent = []
                for i in sorted(span, key=lambda i: (span[i][0], i)):
                    s = rows[i][1]
                    st["entries"] += 1
                    if i in orig:
                        key = lv[orig[i]][3]
                        st["entries_in_verse"] += 1
                        e = [span[i][0], span[i][1], key, orig[i]]
                    elif s:
                        key = best.get(s, s)
                        e = [span[i][0], span[i][1], key]
                    else:
                        st["entries"] -= 1
                        continue
                    if key in lex:
                        st["entries_lex"] += 1
                    ent.append(e)
                if ent:
                    st["verses_aligned"] += 1
                    cov = set()
                    for e in ent:
                        cov.update(range(e[0], e[1] + 1))
                    st["words_covered"] += len(cov)
                    out.setdefault(c, {})[str(v)] = ent
                    samples[(b, int(c), v)] = (app, ent, lv)
        with gzip.GzipFile(os.path.join(a.out, f"{b}.json.gz"), "wb", mtime=0) as f:
            f.write(json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    size = sum(os.path.getsize(os.path.join(a.out, f"{b}.json.gz")) for b in range(1, 67))
    pc = lambda x, y: f"{st[x]}/{st[y]} ({100.0 * st[x] / max(1, st[y]):.2f}%)"
    print("verses aligned       ", pc("verses_aligned", "verses"))
    print("verses text identical", pc("verses_exact", "verses"))
    print("verses not in tables ", st["verses_no_table"])
    print("English words tagged ", pc("words_covered", "words"))
    print("entries              ", st["entries"])
    print("  with lexicon entry ", pc("entries_lex", "entries"))
    print("  tied to lang/ word ", pc("entries_in_verse", "entries"))
    print(f"output size           {size / 1e6:.2f} MB gzipped")
    if a.check:
        for ref in CHECK:
            if ref not in samples:
                print(ref, "MISSING")
                continue
            app, ent, lv = samples[ref]
            print(f"\n== {ref[0]} {ref[1]}:{ref[2]}  {' '.join(app)}")
            for e in ent:
                le = lex.get(e[2])
                ow = lv[e[3]][0] if len(e) > 3 else "(not in lang verse)"
                print(f"  {' '.join(app[e[0]:e[1] + 1]):28} {e[2]:8} {(le[0] + ' = ' + le[2]) if le else '?':30} {ow}")


CHECK = [(1, 1, 1), (1, 3, 15), (2, 20, 3), (5, 6, 4), (9, 17, 45), (18, 19, 25), (19, 23, 1), (19, 119, 105), (20, 3, 5),
         (23, 53, 5), (24, 29, 11), (27, 2, 4), (33, 6, 8), (40, 10, 16), (41, 10, 45), (43, 1, 1), (43, 3, 16),
         (45, 3, 23), (45, 8, 28), (49, 2, 8), (50, 4, 13), (58, 11, 1), (66, 21, 4)]

if __name__ == "__main__":
    main()
