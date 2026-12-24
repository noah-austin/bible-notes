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
  console.log("api ok");
})().catch((e) => { console.error(e); process.exit(1); });
