// workspace-search: one matcher and one ranking for every search over workspaces. Names and numbers are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { byRank, excerpt, indexDocs, search, tokenMatch } from "../workspace-search/index.mjs";
import { withLayouts } from "../layout-swap/index.mjs";

const NOW = Date.parse("2026-01-10T00:00:00Z");
const doc = (key, title, fields = [], more = {}) => ({ key, title, group: "live", at: null, fields: [{ field: "name", text: title }, ...fields.map(([field, text]) => ({ field, text }))], ...more });
const keys = (docs, query, opts) => search(indexDocs(docs), query, { now: NOW, ...opts }).map(h => h.key);

test("a word matches exactly, by prefix, with one typo or inside a word; numbers never fuzzily", () => {
  assert.equal(tokenMatch("retry", "retry"), 1);
  assert.equal(tokenMatch("ret", "retry"), 0.85);
  assert.equal(tokenMatch("rerty", "retry"), 0.55, "swapped neighbours");
  assert.equal(tokenMatch("etr", "retry"), 0.4);
  assert.equal(tokenMatch("et", "retry"), 0);
  assert.equal(tokenMatch("7002", "7012"), 0);
  assert.equal(tokenMatch("70", "7002"), 0.85);
});

test("a workspace is found by every field, and the title outranks PR, branch and links, which outrank the rest", () => {
  const docs = [
    doc("ask", "Pine", [["ask", "Lantern copy"]]), doc("project", "Oak", [["project", "lantern"]]), doc("agent", "Elm", [["agent", "Lantern writer"]]),
    doc("linked", "Ash", [["linked", "ACME-7 Lantern"]]), doc("branch", "Fir", [["branch", "fix/lantern"]]), doc("pr", "Yew", [["pr", "#7002 Lantern"]]),
    doc("name", "Lantern"),
  ];
  const hits = search(indexDocs(docs), "lantern", { now: NOW });
  assert.equal(hits[0].key, "name");
  assert.deepEqual(new Set(hits.slice(1, 4).map(h => h.key)), new Set(["pr", "branch", "linked"]));
  assert.deepEqual(hits.slice(4).map(h => h.key), ["agent", "project", "ask"]);
  assert.equal(hits[0].via, null);
  assert.deepEqual([hits.find(h => h.key === "pr").via.field, hits.find(h => h.key === "pr").via.text], ["pr", "#7002 Lantern"]);
});

test("every word has to match, across fields, and a number finds its PR", () => {
  const docs = [doc("a", "Webhook retries", [["pr", "#7002 Retry failed webhooks"]]), doc("b", "Webhook docs", [["pr", "#7012 Docs"]])];
  assert.deepEqual(keys(docs, "webhook 7002"), ["a"]);
  assert.deepEqual(keys(docs, "#7002"), ["a"]);
  assert.deepEqual(keys(docs, "webhook"), ["b", "a"]);
  assert.deepEqual(keys(docs, "  "), []);
});

test("ties go to the more recent, archived ones come last, and the limit holds", () => {
  const docs = [doc("old", "Kiln one", [], { at: "2025-10-01T00:00:00Z" }), doc("new", "Kiln two", [], { at: "2026-01-09T00:00:00Z" }), doc("gone", "Kiln", [], { group: "archived" })];
  assert.deepEqual(keys(docs, "kiln"), ["new", "old", "gone"]);
  assert.deepEqual(keys(docs, "kiln", { limit: 1 }), ["new"]);
});

test("with layout-swap's withLayouts, the wrong keyboard layout still finds it, after direct matches", () => {
  const docs = [doc("s", "Smart export"), doc("d", "דצשרא")];
  assert.deepEqual(keys(docs, "דצשרא"), ["d"]);
  assert.deepEqual(keys(docs, "דצשרא", { withLayouts }), ["d", "s"]);
  assert.ok(byRank({ rank: { tier: 2, strength: 0 } }, { rank: { tier: 0, strength: 2 }, layoutQuery: "smart" }) < 0);
});

test("excerpt keeps the match in view", () => {
  const text = `${"word ".repeat(30)}lantern tail`;
  const at = text.indexOf("lantern");
  const cut = excerpt(text, [[at, at + 7]], 60);
  assert.ok(cut.text.startsWith("\u2026") && cut.text.includes("lantern"));
  assert.equal(cut.text.slice(...cut.ranges[0]), "lantern");
});

test("excerpt keeps a match that ends on the last character of a text it doesn't cut", () => {
  const text = "retry the lantern"; // 17 characters
  const at = text.indexOf("lantern");
  for (const max of [text.length, text.length + 1]) assert.deepEqual(excerpt(text, [[at, text.length]], max), { text, ranges: [[at, text.length]] }, `max ${max}`);
  assert.deepEqual(excerpt(text, [], text.length), { text, ranges: [] });
  assert.deepEqual(excerpt(text, [], text.length - 1), { text: "retry the lante\u2026", ranges: [] });
});

test("paseo-kit vendors workspace-search as plain JS with its types", async () => {
  const { expected } = await import("../vendor/vendor.mjs");
  assert.deepEqual([...expected("workspace-search").keys()], ["index.d.mts", "index.mjs"]);
});
