# Split a CCEL ThML commentary into per-verse entries using its <scripCom> anchors.
# Robertson: download https://ccel.org/ccel/r/robertson_at/word.xml (one file, public domain), then run this.
# Usage: python3 -I thml.py in.xml out.json
import re, sys, json, html
OSIS = "Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev".split()
BOOK = {b: i + 1 for i, b in enumerate(OSIS)}
BOOK.update({"Psa": 19, "Phm": 57, "Jud": 65})
src = open(sys.argv[1], encoding="utf-8").read()
body = src[src.find("<ThML.body"):]
parts = re.split(r'(<scripCom [^>]*/>)', body)
def text(frag):
    frag = re.sub(r'<scripRef[^>]*>(.*?)</scripRef>', r'\1', frag, flags=re.S)
    frag = re.sub(r'<note[^>]*>.*?</note>', '', frag, flags=re.S)  # footnotes
    frag = re.sub(r'<(b|strong)>\s*(.*?)\s*</\1>', lambda m: '**' + re.sub(r'\s+', ' ', m.group(2)) + '**', frag, flags=re.S)
    frag = re.sub(r'</p>|<br\s*/?>', '\n\n', frag)
    frag = re.sub(r'<h\d[^>]*>.*?</h\d>', '', frag, flags=re.S)
    frag = re.sub(r'<[^>]+>', '', frag)
    frag = html.unescape(frag)
    paras = [re.sub(r'\s+', ' ', p).strip() for p in frag.split('\n\n')]
    paras = [re.sub(r'\( +', '(', re.sub(r' +\)', ')', p)).replace(' ,', ',').replace(' .', '.').replace(' ;', ';') for p in paras if p]
    return paras
out = {}
for i in range(1, len(parts), 2):
    m = re.search(r'parsed="\|([^|]+)\|(\d+)\|(\d+)\|(\d+)\|(\d+)"', parts[i])
    if not m: continue
    bk = BOOK.get(m.group(1))
    if not bk: print("book?", m.group(1)); continue
    ch, vs, ch2, vs2 = map(int, m.groups()[1:])
    paras = text(parts[i + 1])
    # drop the bare reference line CCEL prints under each anchor ("Matt 1:2")
    paras = [p for p in paras if not re.fullmatch(r'[1-3]?\s?[A-Za-z]+\.? \d+:\d+(-\d+(:\d+)?)?', p)]
    if not paras: continue
    e = {"chapter": ch, "vs": vs or None, "ve": (vs2 if ch2 in (0, ch) and vs2 and vs2 != vs else None), "body": "\n\n".join(paras)}
    if ch2 and ch2 != ch: e["chapter_end"] = ch2; e["ve"] = vs2
    out.setdefault(bk, []).append(e)
json.dump(out, open(sys.argv[2], "w"), ensure_ascii=False)
print({k: len(v) for k, v in out.items()}, sum(len(v) for v in out.values()))
