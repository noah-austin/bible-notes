// Run: node test/refs.test.js
const assert = require("assert");
const R = require("../public/refs.js");
const f = (q) => R.format(R.parse(q));
assert.strictEqual(f("rom 8:28"), "Romans 8:28");
assert.strictEqual(f("Romans 8"), "Romans 8");
assert.strictEqual(f("Matthew 8-10"), "Matthew 8-10");
assert.strictEqual(f("1 cor 15:3-4"), "1 Corinthians 15:3-4");
assert.strictEqual(f("pslam 23"), "Psalms 23");
assert.strictEqual(f("first john 1:9"), "1 John 1:9");
assert.strictEqual(f("Jude 3"), "Jude 1:3");
assert.strictEqual(R.parse("matt 40"), null);
assert.strictEqual(R.parse("grace"), null);
const t = "See Rom 8:28, 31; 9:1-4 and John 3. Matthew 8-10, Ps. 23, 1 Cor. 15:3-4, this is 5:3, I am 3:2. Mark 1:15; 2 Cor 5:21.";
assert.deepStrictEqual(R.extract(t).map(R.format), ["Romans 8:28", "Romans 8:31", "Romans 9:1-4", "John 3", "Matthew 8", "Matthew 9", "Matthew 10", "Psalms 23", "1 Corinthians 15:3-4", "Mark 1:15", "2 Corinthians 5:21"]);
assert.strictEqual(R.linkify("read Rom 8:28 today", (a) => "[" + a + "]"), "read [Rom 8:28] today");
// Lowercase, cross-chapter, one-chapter ranges, words that look like books
const ex = (x) => R.extract(x).map(R.format);
assert.deepStrictEqual(ex("mt 10:16 and 1 cor 15:3"), ["Matthew 10:16", "1 Corinthians 15:3"]);
assert.deepStrictEqual(ex("Matthew 10:16-11:1"), ["Matthew 10:16ff", "Matthew 11:1"]);
assert.deepStrictEqual(ex("Jude 3-4"), ["Jude 1:3-4"]);
assert.deepStrictEqual(ex("Rom 8:28, 3 things"), ["Romans 8:28"]);
assert.deepStrictEqual(ex("meeting is 3:30, am 7:00, mark 4 of them"), []);
assert.deepStrictEqual(ex("Mt 10, Is 53:5, Phlm 6"), ["Matthew 10", "Isaiah 53:5", "Philemon 1:6"]);
for (const w of ["truth", "son", "king", "woman", "facts", "judge", "like"]) assert.strictEqual(R.parse(w), null, w);
console.log("refs ok");
