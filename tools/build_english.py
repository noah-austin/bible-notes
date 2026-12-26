"""Download the Berean Standard Bible (public domain) from the Free Use Bible API into english/.

Output: english/{1..66}.json.gz, each {"<chapter>": [items]} where an item is
  ["h", text]            section heading
  ["p"]                  paragraph break
  ["v", n, text]         verse (poetry lines joined with newlines)
Run: python3 tools/build_english.py
"""
import gzip, json, os, ssl, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor

CODES = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split()
API = "https://bible.helloao.org/api/BSB/"
OUT = os.path.join(os.path.dirname(__file__), "..", "english")
CA = os.environ.get("SSL_CERT_FILE") or ("/root/.ccr/ca-bundle.crt" if os.path.exists("/root/.ccr/ca-bundle.crt") else None)
CTX = ssl.create_default_context(cafile=CA) if CA else ssl.create_default_context()

def get(url):
    for i in range(4):
        try:
            with urllib.request.urlopen(url, context=CTX, timeout=30) as r:
                return json.load(r)
        except Exception as e:
            if i == 3: raise
    return None

def text(parts):
    out = []
    for p in parts if isinstance(parts, list) else [parts]:
        if isinstance(p, str): out.append(p)
        elif isinstance(p, dict) and "text" in p:
            out.append(("\n" if p.get("poem") else " ") + p["text"])
        elif isinstance(p, dict) and "lineBreak" in p: out.append("\n")
    return " ".join(x for x in out).replace(" \n", "\n").replace("  ", " ").strip()

def chapter(code, c):
    d = get(f"{API}{code}/{c}.json")
    items = []
    for x in d["chapter"]["content"]:
        t = x.get("type")
        if t == "heading": items.append(["h", text(x.get("content", []))])
        elif t == "line_break":
            if not items or items[-1] != ["p"]: items.append(["p"])
        elif t == "verse": items.append(["v", x["number"], text(x.get("content", []))])
    return c, items

def main():
    os.makedirs(OUT, exist_ok=True)
    books = get(API + "books.json")["books"]
    nch = {b["id"]: b["numberOfChapters"] for b in books}
    with ThreadPoolExecutor(8) as ex:
        for i, code in enumerate(CODES, 1):
            chs = dict(ex.map(lambda c: chapter(code, c), range(1, nch[code] + 1)))
            with gzip.open(os.path.join(OUT, f"{i}.json.gz"), "wt", encoding="utf-8") as f:
                json.dump({str(k): v for k, v in chs.items()}, f, ensure_ascii=False, separators=(",", ":"))
            print(code, len(chs), file=sys.stderr)

if __name__ == "__main__":
    main()
