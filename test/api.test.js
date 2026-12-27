// Run against a live server: BASE=http://localhost:3000 API_TOKEN=... node test/api.test.js
const assert = require("assert");
const BASE = process.env.BASE || "http://localhost:3000";
const H = { "Content-Type": "application/json", Authorization: "Bearer " + process.env.API_TOKEN };
const call = async (p, o = {}) => {
  const r = await fetch(BASE + "/api" + p, { headers: H, ...o, body: o.body && JSON.stringify(o.body) });
  return { status: r.status, data: await r.json() };
};
(async () => {
  assert.strictEqual((await fetch(BASE + "/api/docs")).status, 401);
  // A quick note: its passage is the main ref; a bare "8:3" in the body is filed under the passage's book.
  const note = (await call("/docs", { method: "POST", body: { kind: "note", passage: "Mark 1:40", title: "The leper", body: "Compare 8:3 and Luke 5:13.", tags: "healing, Law" } })).data;
  assert.strictEqual(note.source, "Verse Notes");
  assert.deepStrictEqual(note.tags, ["healing", "law"]);
  let nv = (await call("/verse/41/1/40")).data;
  assert.ok(nv.sections.some((h) => h.doc === note.id && h.main), "note filed at its passage");
  nv = (await call("/verse/41/8/3")).data;
  assert.ok(nv.sections.some((h) => h.doc === note.id && !h.main), "bare ref filed in Mark as a mention");
  assert.strictEqual((await call("/book/41")).data.counts[1], 1);
  assert.ok((await call("/docs?kind=note")).data.docs.some((d) => d.id === note.id));
  assert.ok((await call("/meta")).data.tags.some((t) => t.tag === "healing"));
  assert.strictEqual((await call("/docs/" + note.id, { method: "DELETE" })).status, 200);
  assert.strictEqual((await call("/docs/" + note.id)).status, 404);
  // Reading data carries word links; comparison reports its state without a key.
  const rd = (await call("/read/43/3")).data;
  assert.ok(rd.words && rd.words.verses["16"].length > 5, "word links for John 3:16");
  const cmp = (await call("/compare/43/3/16")).data;
  assert.strictEqual(typeof cmp.enabled, "boolean");

  // Documents: one study, its "## " sections filed under the verses they name.
  const doc = (await call("/docs", { method: "POST", body: { title: "Matthew 6 test", passage: "Matthew 6", body: "Intro, see Luke 11:2.\n\n## Verses 2-4: Giving\n\n> **v. 3** \"do not let your left hand know\"\n\n- point, compare 5:48\n\n## 7:7-11: Asking\n\n**Application:** ask." } })).data;
  assert.strictEqual(doc.kind, "study");
  let v = (await call("/verse/40/6/3")).data;
  const sec = v.sections.find((h) => h.doc === doc.id);
  assert.ok(sec && sec.main && sec.heading === "Verses 2-4: Giving" && sec.anchor === "verses-2-4-giving", "section filed at 6:2-4");
  v = (await call("/verse/40/7/9")).data;
  assert.ok(v.sections.some((h) => h.doc === doc.id && h.heading === "7:7-11: Asking"));
  v = (await call("/verse/40/5/48")).data;
  assert.ok(v.sections.some((h) => h.doc === doc.id && !h.main), "a mention links but is not main");
  const rd6 = (await call("/read/40/6")).data;
  assert.ok(rd6.docs.starts[2].some((x) => x.doc === doc.id));
  let sr = (await call("/search?q=" + encodeURIComponent("left hand"))).data;
  assert.ok(sr.hits.some((h) => h.doc === doc.id && h.anchor === "verses-2-4-giving"));
  sr = (await call("/search?q=" + encodeURIComponent("Mt 6:3"))).data;
  assert.strictEqual(sr.kind, "ref");
  // A stale save from another device is refused.
  assert.strictEqual((await call("/docs/" + doc.id, { method: "PUT", body: { body: "x", base: "2000-01-01T00:00:00Z" } })).status, 409);
  const up = (await call("/docs/" + doc.id, { method: "PUT", body: { body: "## John 3:16\n\nLove.", base: doc.updated_at } })).data;
  assert.strictEqual(up.title, "Matthew 6 test");
  assert.ok((await call("/verse/43/3/16")).data.sections.some((h) => h.doc === doc.id));
  assert.ok(!(await call("/verse/40/6/3")).data.sections.some((h) => h.doc === doc.id && h.heading), "old section filing removed");
  assert.strictEqual((await call("/docs/" + doc.id, { method: "DELETE" })).status, 200);
  console.log("api ok");
})().catch((e) => { console.error(e); process.exit(1); });
