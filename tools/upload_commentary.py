# Upload a {book: [entries]} JSON file to Darash as one commentary. Usage: upload.py file.json meta.json
import json, sys, subprocess
API = "https://web-production-73c0de4c.up.railway.app/api/commentaries/"
data = json.load(open(sys.argv[1])); meta = json.load(open(sys.argv[2])); slug = meta["slug"]
def call(method, path, body):
    r = subprocess.run(["curl", "-s", "-X", method, "-H", "Content-Type: application/json", "--data-binary", "@-", API + path],
                       input=json.dumps(body).encode(), capture_output=True)
    return r.stdout.decode()[:200]
print(call("PUT", slug, meta))
total = 0
for bk, entries in sorted(data.items(), key=lambda x: int(x[0])):
    for e in entries: e["book"] = int(bk)
    for i in range(0, len(entries), 2000):
        out = call("POST", slug + "/entries", {"entries": entries[i:i + 2000], "replace": i == 0})
        if '"added"' not in out: print("FAIL", bk, out)
        else: total += json.loads(out)["added"]
print(slug, "uploaded", total)
