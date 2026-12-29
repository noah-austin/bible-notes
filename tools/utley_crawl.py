# Polite download of Bob Utley's chapter pages (freebiblecommentary.org allows it in robots.txt).
import re, os, time, subprocess, sys
BASE = "https://www.freebiblecommentary.org"
OUT = sys.argv[1]
def get(path):
    for t in range(3):
        r = subprocess.run(["curl", "-s", "-A", "curl/8", "-w", "\n%{http_code}", BASE + path], capture_output=True)
        body, code = r.stdout.rsplit(b"\n", 1)
        if code == b"200": return body
        time.sleep(5)
    return None
vols = []
for sec in ["new_testament_studies", "old_testament_studies"]:
    s = open(os.path.join(OUT, "..", "raw", sec + ".wc.html"), encoding="latin1").read()
    for h in re.findall(r'<a href="([^"]*VOL[^"]*\.html)"', s):
        if "VOL12P" in h: continue
        p = h if h.startswith("/") else "/" + sec + "/" + h
        if p not in vols: vols.append(p)
pages = []
for v in vols:
    s = get(v); time.sleep(1.5)
    if not s: print("toc fail", v, flush=True); continue
    d = v.rsplit("/", 1)[0]
    for h in re.findall(rb'href="([^"]+_[0-9]+[A-Za-z]?\.html)"', s):
        h = h.decode()
        p = h if h.startswith("/") else d + "/" + h
        if p not in pages: pages.append(p)
print(len(vols), "volumes,", len(pages), "pages", flush=True)
for i, p in enumerate(pages):
    f = os.path.join(OUT, p.strip("/").replace("/", "__"))
    if os.path.exists(f): continue
    s = get(p)
    if s: open(f, "wb").write(s)
    else: print("fail", p, flush=True)
    if i % 50 == 0: print(i, p, flush=True)
    time.sleep(1.5)
print("done", flush=True)
