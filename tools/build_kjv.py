# Builds english/kjv.json.gz: the King James Version (public domain), used only to show the wording the
# Treasury of Scripture Knowledge's key words come from. Source: the Free Use Bible API's complete KJV.
# Output: {"book": {"chapter": {"verse": "text"}}}, book numbers 1-66.
# Usage: python3 tools/build_kjv.py complete.json english/kjv.json.gz
import gzip, json, re, sys
d = json.load(open(sys.argv[1], encoding="utf-8"))
out = {}
for bi, b in enumerate(d["books"], 1):
    for ch in b["chapters"]:
        c = ch["chapter"]
        for it in c["content"]:
            if it.get("type") != "verse": continue
            parts = []
            for x in it["content"]:
                if isinstance(x, str): parts.append(x)
                elif isinstance(x, dict) and "text" in x: parts.append(x["text"])
            t = re.sub(r"\s+", " ", " ".join(parts).replace("\u00b6", "")).strip()
            out.setdefault(str(bi), {}).setdefault(str(c["number"]), {})[str(it["number"])] = t
with gzip.open(sys.argv[2], "wt", encoding="utf-8") as f: json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(len(out), "books", sum(len(v) for b in out.values() for v in b.values()), "verses")
