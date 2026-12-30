import { test } from "node:test";
import assert from "node:assert/strict";
import { SETTINGS_NAME_GAP, settingsGroup } from "../settings-group/index.ts";

type El = { type: string; props: Record<string, any>; children: any[] };
const h = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({ type, props: props ?? {}, children }) as El;
const theme = { colors: { foreground: "#111", foregroundMuted: "#777", surface2: "#eee", border: "#ddd" } };

/** One mounted group: `draw()` renders again with the state the last press or hover left. */
function mount(props: { compact?: boolean; tip?: { text: string; label: string } }) {
  let open = false;
  const useState = () => [open, (next: boolean | ((was: boolean) => boolean)) => { open = typeof next === "function" ? next(open) : next; }];
  const Group = settingsGroup<El>({ createElement: h, useState, View: "View", Text: "Text", Pressable: "Pressable", Icon: "Icon" });
  return () => Group({ title: "Engine", theme, compact: props.compact ?? false, tip: props.tip, children: "ROWS" });
}
const all = (node: unknown): El[] => node && typeof node === "object" ? [node as El, ...(node as El).children.flatMap(all)] : [];
const words = (el: El) => all(el).filter(e => e.type === "Text").map(e => e.children[0]);

test("the name is a header 8 px over the content, with no distance of its own outside", () => {
  const el = mount({})();
  assert.equal(SETTINGS_NAME_GAP, 8);
  assert.deepEqual(el.props.style, { gap: 8 });
  assert.equal(all(el).find(e => e.type === "Text")!.props.accessibilityRole, "header");
  assert.deepEqual(words(el), ["Engine"]);
  assert.deepEqual(el.children[1].children, ["ROWS"]);
  assert.ok(!all(el).some(e => e.type === "Pressable"), "no tip, no button");
});

test("a tip opens on hover or a press, closes on a second press, on leaving and on blur", () => {
  const draw = mount({ tip: { text: "What runs.", label: "About Engine" } });
  const button = () => all(draw()).find(e => e.type === "Pressable")!.props;
  const isOpen = () => words(draw()).includes("What runs.");
  assert.equal(button().accessibilityLabel, "About Engine");
  assert.equal(button().accessibilityHint, "What runs.");
  assert.equal(isOpen(), false);
  for (const [on, off] of [["onPress", "onPress"], ["onHoverIn", "onHoverOut"], ["onPress", "onBlur"]]) {
    button()[on]();
    assert.equal(isOpen(), true, on);
    assert.deepEqual(button().accessibilityState, { expanded: true });
    button()[off]();
    assert.equal(isOpen(), false, off);
  }
});

test("on a phone the tip's button is 44 px without making the heading taller", () => {
  const el = mount({ compact: true, tip: { text: "What runs.", label: "About Engine" } })();
  const box = all(el).find(e => e.children[0]?.type === "Pressable")!;
  const { height, width } = box.children[0].props.style;
  assert.deepEqual([width, height], [44, 44]);
  assert.equal(height + 2 * box.props.style.marginVertical, 20);
});
