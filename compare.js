// Commentary comparison: for one verse, Claude reads what each commentary in the library says
// and returns where they agree, where they differ, and what each one adds. Results are cached
// in the database, so each verse is compared once (until its commentaries change).
// Needs ANTHROPIC_API_KEY on the server; without it the feature stays hidden.
const crypto = require("crypto");
const Anthropic = require("@anthropic-ai/sdk").default;

const MODEL = process.env.COMPARE_MODEL || "claude-opus-5-6";
const enabled = () => !!process.env.ANTHROPIC_API_KEY;
let client = null;
const getClient = () => (client = client || new Anthropic());

const SYSTEM = `You compare Bible commentaries for a serious lay Bible student who reads the NASB 1995.
You are given one verse and what several commentaries say about the passage that contains it.
Report faithfully what the commentaries actually say about this verse. Attribute every view to the
commentary that holds it, using the short names given. Do not add your own interpretation, do not
take sides, and do not mention commentaries that were not provided. If they substantially agree,
say so plainly instead of inventing differences. Older commentaries may wander into nearby verses;
focus on what bears on the given verse. Write plain, clear English, short sentences, no jargon
without a brief explanation, no emojis or decorative symbols.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "agree", "differ", "distinctive"],
  properties: {
    summary: { type: "string", description: "Two or three sentences: what the commentaries say this verse means." },
    agree: { type: "array", items: { type: "string" }, description: "Points most or all of them share. 1 to 4 items." },
    differ: {
      type: "array",
      description: "Real disagreements or different emphases. Empty if none.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "views"],
        properties: {
          question: { type: "string", description: "The question they answer differently, as a short question." },
          views: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["who", "view"],
              properties: { who: { type: "string" }, view: { type: "string" } },
            },
          },
        },
      },
    },
    distinctive: {
      type: "array",
      description: "One notable point each commentary adds that the others do not. One item per commentary at most.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["who", "point"],
        properties: { who: { type: "string" }, point: { type: "string" } },
      },
    },
  },
};

// A fingerprint of the input, so a cached comparison is redone if the commentaries change.
function hashOf(groups) {
  const h = crypto.createHash("sha256");
  for (const g of groups) { h.update(g.slug); for (const e of g.entries) h.update(String(e.id)); }
  return h.digest("hex").slice(0, 32);
}

async function generate({ label, verseText, groups }) {
  const docs = groups.map((g) => {
    const body = g.entries.map((e) => (e.heading ? e.heading + "\n" : "") + e.body).join("\n\n");
    return `<commentary name="${g.short || g.title}" tradition="${g.tradition || ""}">\n${body}\n</commentary>`;
  }).join("\n\n");
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [{
      role: "user",
      content: `${docs}\n\nVerse: ${label}${verseText ? ` ("${verseText}", Berean Standard Bible)` : ""}\n\nCompare what these commentaries say about ${label}.`,
    }],
  });
  if (response.stop_reason !== "end_turn") {
    throw new Error(response.stop_reason === "refusal" ? "The comparison was declined." : `The comparison stopped early (${response.stop_reason}).`);
  }
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { result: JSON.parse(text), model: response.model };
}

module.exports = { enabled, generate, hashOf, MODEL };
