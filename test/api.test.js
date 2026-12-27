// Run against a live server: BASE=http://localhost:3000 API_TOKEN=... node test/api.test.js
const assert = require("assert");
const BASE = process.env.BASE || "http://localhost:3000";
const H = { "Content-Type": "application/json", Authorization: "Bearer " + process.env.API_TOKEN };
const call = async (p, o = {}) => {
  const r = await fetch(BASE + "/api" + p, { headers: H, ...o, body: o.body && JSON.stringify(o.body) });
  return { status: r.status, data: await r.json() };
};
(async () => {
  assert.strictEqual((await fetch(BASE + "/api/notes")).status, 401);
  const a = (await call("/notes", { method: "POST", body: { passage: "Matthew 8:1-4", title: "The leper", body: "He touched him. Compare Lev 13:45-46 and Mark 1:40.", tags: "healing, Law" } })).data;
  assert.deepStrictEqual(a.tags, ["healing", "law"]);
  assert.ok(a.refs.some((r) => r.main && r.book === 40 && r.ch === 8 && r.vs === 1 && r.ve === 4));
  const b = (await call("/notes/bulk", { method: "POST", body: { notes: [{ passage: "Matthew 8", body: "Authority over everything." }, { title: "Storm", body: "What kind of man is this? Matt 8:27; Ps 107:29" }] } })).data;
  assert.strictEqual(b.created, 2);
  let s = (await call("/notes?q=" + encodeURIComponent("mt 8:3"))).data;
  assert.strictEqual(s.kind, "ref");
  assert.strictEqual(s.notes.length, 2); // the leper note (8:1-4) and the whole-chapter note
  s = (await call("/notes?q=" + encodeURIComponent("Matthew 8"))).data;
  assert.strictEqual(s.notes.length, 3);
  s = (await call("/notes?q=" + encodeURIComponent("leviticus 13:46"))).data;
  assert.strictEqual(s.notes.length, 1);
  s = (await call("/notes?q=authority")).data;
  assert.strictEqual(s.kind, "text");
  assert.strictEqual(s.notes.length, 1);
  s = (await call("/notes?tag=healing")).data;
  assert.strictEqual(s.notes.length, 1);
  const ch = (await call("/chapter/40/8")).data;
  assert.strictEqual(ch.notes.length, 3);
  const u = (await call("/notes/" + a.id, { method: "PUT", body: { passage: "Matthew 8:2-3" } })).data;
  assert.ok(u.refs.some((r) => r.main && r.vs === 2 && r.ve === 3));
  assert.strictEqual(u.title, "The leper");
  assert.strictEqual((await call("/notes/" + a.id, { method: "DELETE" })).status, 200);
  assert.strictEqual((await call("/notes/" + a.id)).status, 404);
  for (const id of b.ids) await call("/notes/" + id, { method: "DELETE" });

  // Bare "8:3" in the body is filed under the main passage's book; the notes library sees it.
  const bare = (await call("/notes", { method: "POST", body: { passage: "Mark 1:40", body: "Compare 8:3 and Luke 5:13." } })).data;
  assert.ok(bare.refs.some((r) => !r.main && r.book === 41 && r.ch === 8 && r.vs === 3), "bare ref filed in Mark");
  const ov = (await call("/notes-overview")).data;
  assert.ok(ov.books.some((x) => x.book === 41 && x.filed >= 1));
  const bn = (await call("/book/41/notes")).data;
  assert.ok(bn.notes.some((n) => n.id === bare.id && n.at.main && n.at.ch === 1));
  // Reading data carries word links; comparison reports its state without a key.
  const rd = (await call("/read/43/3")).data;
  assert.ok(rd.words && rd.words.verses["16"].length > 5, "word links for John 3:16");
  const cmp = (await call("/compare/43/3/16")).data;
  assert.strictEqual(typeof cmp.enabled, "boolean");
  await call("/notes/" + bare.id, { method: "DELETE" });

  // Studies: parts number themselves in order, the note knows its neighbours, and reordering works.
  const S = "Test study " + Date.now();
  const p1 = (await call("/notes", { method: "POST", body: { passage: "John 1:1", title: "One", study: S } })).data;
  const p2 = (await call("/notes", { method: "POST", body: { passage: "John 1:2", title: "Two", study: S } })).data;
  assert.strictEqual(p1.part, 1); assert.strictEqual(p2.part, 2);
  const nav = (await call("/notes/" + p2.id)).data.studyNav;
  assert.deepStrictEqual([nav.index, nav.total, nav.prev.id, nav.next], [2, 2, p1.id, null]);
  assert.ok((await call("/studies")).data.studies.some((x) => x.study === S && x.n === 2));
  await call("/studies/" + encodeURIComponent(S) + "/order", { method: "PUT", body: { ids: [p2.id, p1.id] } });
  assert.deepStrictEqual((await call("/studies/" + encodeURIComponent(S))).data.notes.map((x) => x.id), [p2.id, p1.id]);
  // Renaming carries every part along.
  const S2 = S + " renamed";
  assert.strictEqual((await call("/studies/" + encodeURIComponent(S), { method: "PUT", body: { name: S2 } })).data.name, S2);
  assert.strictEqual((await call("/notes/" + p1.id)).data.study, S2);
  await call("/studies/" + encodeURIComponent(S2), { method: "PUT", body: { subtitle: "A test subtitle" } });
  assert.strictEqual((await call("/studies/" + encodeURIComponent(S2))).data.subtitle, "A test subtitle");
  for (const x of [p1, p2]) await call("/notes/" + x.id, { method: "DELETE" });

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
