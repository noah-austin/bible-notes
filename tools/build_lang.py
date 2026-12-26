# Build the original-language data files in lang/ from STEPBible data (Tyndale House, CC BY 4.0).
# Usage: python3 tools/build_lang.py /path/to/STEPBible-Data
# Source files (not committed): TAGNT, TAHOT, TBESG, TBESH, TEGMC, TEHMC from github.com/STEPBible/STEPBible-Data
import sys, os, re, json, gzip, glob, html
from collections import defaultdict

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), "..", "lang")
os.makedirs(os.path.join(OUT, "text"), exist_ok=True)

ABBR = "Gen Exo Lev Num Deu Jos Jdg Rut 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Neh Est Job Psa Pro Ecc Sng Isa Jer Lam Ezk Dan Hos Jol Amo Oba Jon Mic Nam Hab Zep Hag Zec Mal Mat Mrk Luk Jhn Act Rom 1Co 2Co Gal Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jn 2Jn 3Jn Jud Rev".split()
BOOK = {a: i + 1 for i, a in enumerate(ABBR)}

def files(pattern):
    out = sorted(glob.glob(os.path.join(SRC, "**", pattern), recursive=True))
    out = [f for f in out if "Older Formats" not in f and "OLD format" not in f]
    assert out, pattern
    return out

text = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))  # book -> ch -> v -> words
index = defaultdict(list)  # strong -> ["b.c.v"]
morph_used = set()

def norm_strong(s):
    m = re.match(r"([GH])(\d+)([A-Za-z]?)", s)
    return (m.group(1) + m.group(2).zfill(4) + m.group(3)) if m else ""

def add_index(strong, b, c, v):
    key = f"{b}.{c}.{v}"
    lst = index[strong]
    if not lst or lst[-1] != key:
        lst.append(key)

# ---- Greek NT ----
for f in files("TAGNT *.txt"):
    pending = {}
    for line in open(f, encoding="utf-8-sig"):
        cols = line.rstrip("\n").split("\t")
        m = re.match(r"^([1-3]?[A-Z][a-z]{1,2})\.(\d+)\.(\d+)#(\d+)=(\S+)$", cols[0])
        if not m or len(cols) < 5:
            continue
        ab, c, v, n, typ = m.groups()
        if ab not in BOOK:
            continue
        b = BOOK[ab]
        greek = re.sub(r"\s*\(.*\)$", "", cols[1]).strip()
        tm = re.search(r"\((.*)\)$", cols[1])
        translit = tm.group(1) if tm else ""
        eng = cols[2].strip()
        sg = cols[3].split("=")
        strong = norm_strong(sg[0])
        morph = sg[1].strip() if len(sg) > 1 else ""
        lemma_gloss = cols[4].split("=", 1)
        lemma = lemma_gloss[0].strip()
        word = [greek, translit, eng, strong, morph, lemma]
        key = (b, int(c), int(v))
        # Uppercase N = in NA27/28 (the modern critical text); keep others only if the verse has no N words.
        pending.setdefault(key, {"N": [], "rest": []})["N" if "N" in typ else "rest"].append(word)
    for (b, c, v), d in pending.items():
        words = d["N"] or d["rest"]
        text[b][c][v] = words
        for w in words:
            if w[3]:
                add_index(w[3], b, c, v)
            morph_used.add(w[4])

# ---- Hebrew OT ----
for f in files("TAHOT *.txt"):
    for line in open(f, encoding="utf-8-sig"):
        cols = line.rstrip("\n").split("\t")
        m = re.match(r"^([1-3]?[A-Z][a-z]{1,2})\.(\d+)\.(\d+)(?:\([^)]*\))?#(\d+)=(\S+)$", cols[0])
        if not m or len(cols) < 6:
            continue
        ab, c, v, n, typ = m.groups()
        if ab not in BOOK:
            continue
        b, c, v = BOOK[ab], int(c), int(v)
        heb = cols[1].strip()
        translit = cols[2].strip()
        eng = cols[3].strip()
        # Main word is the one in braces; prefixes like "in/" are separate parts.
        strongs = cols[4]
        mm = re.search(r"\{(H\d+[A-Za-z]?)\}", strongs)
        strong = norm_strong(mm.group(1)) if mm else norm_strong(strongs.split("/")[0])
        grammar = cols[5].strip()
        # Full morph code for each part: "HR/Ncfsa" -> ["HR", "HNcfsa"]
        parts = grammar.split("/")
        codes = [parts[0]] + ["H" + p for p in parts[1:]] if parts and parts[0].startswith("H") else parts
        main_i = next((i for i, s in enumerate(strongs.split("/")) if "{" in s), len(codes) - 1)
        morph = codes[main_i] if main_i < len(codes) else (codes[-1] if codes else "")
        lemma = ""
        lm = re.search(r"\{" + re.escape(mm.group(1)) + r"=([^=}]+)=", cols[11]) if mm and len(cols) > 11 else None
        if lm:
            lemma = lm.group(1)
        text[b][c][v].append([heb, translit, eng, strong, morph, lemma])
        if strong:
            add_index(strong, b, c, v)
        for cd in codes:
            morph_used.add(cd)

for b, chs in text.items():
    data = {c: {v: chs[c][v] for v in sorted(chs[c])} for c in sorted(chs)}
    with gzip.open(os.path.join(OUT, "text", f"{b}.json.gz"), "wt", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
print("books", len(text), "verses", sum(len(vs) for chs in text.values() for vs in chs.values()))

# ---- Lexicons ----
def clean_def(s):
    s = s.replace("<BR />", "\n").replace("<BR>", "\n").replace("<br>", "\n")
    s = re.sub(r"<ref='([^']+)'>([^<]*)</ref>", r"\2", s)
    s = re.sub(r"</?(re|ref)[^>]*>", "", s)
    s = re.sub(r"<(?!/?(b|i)>)[^>]+>", "", s)
    s = re.sub(r"__", "", s)
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n\s*", "\n", s).strip()
    return s

lex = {}
for f in files("TBESG *.txt") + files("TBESH *.txt"):
    for line in open(f, encoding="utf-8-sig"):
        cols = line.rstrip("\n").split("\t")
        if len(cols) < 8 or not re.match(r"^[GH]\d", cols[0]):
            continue
        d = cols[1].split("=")[0].strip()
        key = norm_strong(d)
        if not key or key in lex:
            continue
        lex[key] = [cols[3].strip(), cols[4].strip(), cols[6].strip(), clean_def(cols[7]), len(index.get(key, []))]
# Strongs in the text with no exact lexicon entry fall back to the plain number.
for s in list(index):
    if s not in lex:
        base = re.sub(r"[A-Za-z]$", "", s)
        cand = next((k for k in lex if re.sub(r"[A-Za-z]$", "", k) == base), None)
        if cand:
            lex[s] = lex[cand][:4] + [len(index[s])]
with gzip.open(os.path.join(OUT, "lexicon.json.gz"), "wt", encoding="utf-8") as fh:
    json.dump(lex, fh, ensure_ascii=False, separators=(",", ":"))
print("lexicon", len(lex))

# ---- Morphology codes ----
morph = {}
for f in files("TEGMC *.txt") + files("TEHMC *.txt"):
    for line in open(f, encoding="utf-8-sig"):
        cols = line.rstrip("\n").split("\t")
        if len(cols) >= 2 and cols[0] in morph_used and cols[1].startswith("Function="):
            morph[cols[0]] = re.sub(r"\s*;\s*", "; ", cols[1]).strip()
with gzip.open(os.path.join(OUT, "morph.json.gz"), "wt", encoding="utf-8") as fh:
    json.dump(morph, fh, ensure_ascii=False, separators=(",", ":"))
print("morph", len(morph), "of", len(morph_used))

def refkey(r):
    return tuple(int(x) for x in r.split("."))
index = {k: sorted(v, key=refkey) for k, v in index.items()}
with gzip.open(os.path.join(OUT, "index.json.gz"), "wt", encoding="utf-8") as fh:
    json.dump(index, fh, separators=(",", ":"))
print("index", len(index))
