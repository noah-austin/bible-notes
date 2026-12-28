# Builds lang/strongs.json.gz from Strong's dictionaries (James Strong, 1890, public domain), JSON edition by
# Open Scriptures (github.com/openscriptures/strongs, CC BY-SA). Usage:
#   python3 -I tools/build_strongs.py strongs-greek-dictionary.js strongs-hebrew-dictionary.js lang/strongs.json.gz
# Output: {"G3319": [definition, KJV renderings, derivation], ...}
import json, re, sys, gzip

def read(fn):
    t = open(fn, encoding="utf-8").read()
    return json.loads(t[t.index("{", t.index("=")):t.rindex("}") + 1])

out = {}
for fn in sys.argv[1:3]:
    for k, e in read(fn).items():
        tidy = lambda s: re.sub(r"\s+", " ", (s or "")).strip().rstrip(";").strip()
        d, frm = tidy(e.get("strongs_def")), tidy(e.get("derivation"))
        if not d and frm: d, frm = frm, ""  # some entries put the whole definition in the derivation
        out[k] = [d, tidy(e.get("kjv_def")).rstrip("."), frm]
with gzip.open(sys.argv[3], "wt", encoding="utf-8") as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
print(len(out), "entries")
