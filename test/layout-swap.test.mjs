// layout-swap: a query typed on the wrong keyboard layout still finds what was meant. Merged from the module tests of
// the two plugins that each kept a copy (one had drifted to a subset).
import test from "node:test";
import assert from "node:assert/strict";
import { swapLayout, layoutQueries, withLayouts, filterWithLayouts, layoutHint, usKey, LayoutCapture } from "../layout-swap/index.mjs";

test("swapLayout round trips standard Israeli keys and leaves unmapped text", () => {
  assert.equal(swapLayout("smart session", "hebrew"), "דצשרא דקדדןםמ");
  assert.equal(swapLayout("דצשרא דקדדןםמ", "english"), "smart session");
  assert.equal(swapLayout("SMART 42 🙂-é", "hebrew"), "דצשרא 42 🙂-é");
  const keys = "qwertyuiopasdfghjkl;'zxcvbnm,./";
  assert.equal(swapLayout(swapLayout(keys, "hebrew"), "english"), keys);
  assert.equal(swapLayout("", "english"), "");
  assert.equal(swapLayout("׳קנ", "english"), "web", "macOS geresh sits on W");
});

test("layoutQueries offers script-appropriate variants, Android Q/W punctuation and Russian, never the query itself", () => {
  assert.ok(layoutQueries("דצשרא").includes("smart"));
  assert.ok(layoutQueries("'-קראט").includes("qwerty"), "Android Hebrew apostrophe and hyphen are Q and W");
  assert.ok(layoutQueries("qwerty").includes("'-קראט"));
  assert.ok(layoutQueries("ыьфке").includes("smart"));
  assert.ok(layoutQueries("ghbdtn").includes("привет"));
  assert.deepEqual(layoutQueries("42 🙂"), []);
  assert.deepEqual(layoutQueries("   "), []);
  for (const q of ["smart", "דצשרא", "ыьфке"]) assert.ok(!layoutQueries(q).includes(q));
});

test("a physical reconstruction replaces the tables, unless it is the query", () => {
  assert.deepEqual(layoutQueries("سمرات", "smart"), ["smart"]);
  assert.deepEqual(layoutQueries("smart", "smart"), layoutQueries("smart"));
  assert.deepEqual(layoutQueries("smart", null), layoutQueries("smart"));
});

const titles = ["Smart Session", "Invoice exports", "שלום", "דצשרא notes"];
const run = q => titles.filter(t => t.toLowerCase().includes(q.toLowerCase()));

test("withLayouts: typed matches first in their order, then converted ones, never twice", () => {
  assert.deepEqual(withLayouts("דצשרא", run), [
    { hit: "דצשרא notes", layoutQuery: null },
    { hit: "Smart Session", layoutQuery: "smart" },
  ]);
  assert.deepEqual(withLayouts("akuo", run), [{ hit: "שלום", layoutQuery: "שלום" }]);
  assert.deepEqual(withLayouts("invoice", run), [{ hit: "Invoice exports", layoutQuery: null }]);
  assert.deepEqual(withLayouts("smart", run).map(r => r.hit), ["Smart Session", "דצשרא notes"]);
  assert.deepEqual(withLayouts("", run).map(r => r.layoutQuery), titles.map(() => null), "a blank query runs once, as typed");
  assert.deepEqual(withLayouts("سمرات", run, { physical: "smart" }), [{ hit: "Smart Session", layoutQuery: "smart" }]);
  const objects = titles.map(title => ({ title }));
  const twice = withLayouts("דצשרא", q => objects.filter(o => o.title.toLowerCase().includes(q)).map(o => ({ ...o })), { keyOf: o => o.title });
  assert.deepEqual(twice.map(r => r.hit.title), ["דצשרא notes", "Smart Session"], "keyOf tells copies apart");
});

test("filterWithLayouts keeps the list's own order with the query that found each item", () => {
  const items = ["Smart Session", "דצשרא notes", "Invoice exports"];
  assert.deepEqual(filterWithLayouts(items, (t, q) => t.toLowerCase().includes(q), "דצשרא"), [
    { hit: "Smart Session", layoutQuery: "smart" },
    { hit: "דצשרא notes", layoutQuery: null },
  ]);
  assert.deepEqual(filterWithLayouts(items, (t, q) => t.toLowerCase().includes(q), "سمرات", "smart"), [{ hit: "Smart Session", layoutQuery: "smart" }]);
});

test("layoutHint names the converted query only when it finds more than the typed one", () => {
  assert.equal(layoutHint([{ layoutQuery: "smart" }]), "smart");
  assert.equal(layoutHint([{ layoutQuery: null }, { layoutQuery: "smart" }]), null);
  assert.equal(layoutHint([{ layoutQuery: null }, { layoutQuery: "smart" }, { layoutQuery: "smart" }]), "smart");
  assert.equal(layoutHint([]), null);
});

test("usKey reads the US QWERTY character of a physical key", () => {
  assert.equal(usKey({ key: "ד", code: "KeyS" }), "s");
  assert.equal(usKey({ key: "ד", code: "KeyS", shiftKey: true }), "S");
  assert.equal(usKey({ key: "2", code: "Digit2", shiftKey: true }), "@");
  assert.equal(usKey({ key: " ", code: "Space" }), " ");
  assert.equal(usKey({ key: "ת", code: "Comma" }), ",");
  assert.equal(usKey({ key: "x", code: "F5" }), null);
});

test("LayoutCapture rebuilds Hebrew, Russian and untabled layouts; paste, selection and IME reset; backspace stays aligned", () => {
  for (const text of ["דצשרא דקדדןםמ", "ыьфке ыуыышщт", "سمرات سيسسيون"]) {
    const c = new LayoutCapture();
    let value = "", physical = null;
    for (const [i, key] of [...text].entries()) {
      const letter = "smart session"[i];
      c.key({ key, code: letter === " " ? "Space" : `Key${letter.toUpperCase()}` }, value, value.length, value.length);
      value += key; physical = c.change(value);
    }
    assert.equal(physical, "smart session");
    c.key({ key: "Backspace", code: "Backspace" }, value, value.length, value.length);
    value = value.slice(0, -1); assert.equal(c.change(value), "smart sessio");
    assert.equal(c.change("pasted text"), null);
    c.key({ key: "ד", code: "KeyS" }, "pasted text", 11, 11);
    assert.equal(c.change("pasted textד"), null, "typing after paste cannot resurrect stale keys");
    c.change("");
    c.key({ key: "ד", code: "KeyS" }, "", 0, 0); assert.equal(c.change("ד"), "s");
    c.key({ key: "Backspace", code: "Backspace" }, "ד", 1, 1); assert.equal(c.change(""), null, "an emptied field has nothing to convert");
    c.key({ key: "ד", code: "KeyS" }, "", 0, 0); assert.equal(c.change("ד"), "s");
    c.key({ key: "צ", code: "KeyM" }, "ד", 0, 1); assert.equal(c.change("צ"), null, "a selection edit drops the capture");
    c.change("");
    c.key({ key: "ד", code: "KeyS", isComposing: true }, "", 0, 0); assert.equal(c.change("ד"), null);
    c.reset(); assert.equal(c.change("IME"), null);
  }
});

test("LayoutCapture ignores modifiers alone and drops on shortcuts", () => {
  const c = new LayoutCapture();
  c.key({ key: "Shift", code: "ShiftLeft" }, "", 0, 0);
  c.key({ key: "ד", code: "KeyS" }, "", 0, 0); assert.equal(c.change("ד"), "s");
  c.key({ key: "v", code: "KeyV", ctrlKey: true }, "ד", 1, 1); assert.equal(c.change("דv"), null);
});

test("paseo-kit vendors layout-swap as plain JS with its types", async () => {
  const { expected } = await import("../vendor/vendor.mjs");
  assert.deepEqual([...expected("layout-swap").keys()], ["index.d.mts", "index.mjs"]);
});
