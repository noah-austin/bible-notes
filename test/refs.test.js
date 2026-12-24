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
console.log("refs ok");
