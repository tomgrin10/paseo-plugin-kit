import { test } from "node:test";
import assert from "node:assert/strict";
import { HOST_POPOVER_CONTENT, hostPopoversAreRawCanvas, popoverCanvas } from "../popover-canvas/index.ts";

type El = { type: unknown; props: Record<string, unknown> | null; children: unknown[] };
const h = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): El => ({ type, props, children });
const Fragment = "Fragment", View = "View", ScrollView = "ScrollView";
const deps = { createElement: h, Fragment, View, ScrollView };

test("raw canvas is read from the 0.20 client capabilities", () => {
  assert.equal(hostPopoversAreRawCanvas({ addComposerPillItem() {} }), true);
  assert.equal(hostPopoversAreRawCanvas({ addAction() {} }), true);
  assert.equal(hostPopoversAreRawCanvas({ addComposerPill() {}, addHeaderButton() {} }), false);
  assert.equal(hostPopoversAreRawCanvas(undefined), false);
});

test("older host: the body passes through, no padding, no second scroller", () => {
  const Canvas = popoverCanvas(deps, false);
  const el = Canvas({ header: "H", children: "B", footer: "F" }) as El;
  assert.equal(el.type, Fragment);
  assert.deepEqual(el.children, ["H", "B", "F"]);
  const json = JSON.stringify(el);
  assert.ok(!json.includes("ScrollView") && !json.includes("padding"));
});

test("raw canvas: what the old host gave, one scroller, header and footer pinned", () => {
  const Canvas = popoverCanvas(deps, true);
  const el = Canvas({ header: "H", children: "B", footer: "F", testID: "t" }) as El;
  assert.equal(el.type, View);
  assert.deepEqual(el.props, { style: { flex: 1, minHeight: 0 }, testID: "t" });
  const [header, scroller, footer] = el.children as El[];
  assert.equal(header.children[0], "H");
  assert.equal(scroller.type, ScrollView);
  assert.deepEqual((scroller.props as { contentContainerStyle: unknown }).contentContainerStyle, { ...HOST_POPOVER_CONTENT });
  assert.deepEqual(scroller.children, ["B"]);
  assert.equal(footer.children[0], "F");
  assert.equal(HOST_POPOVER_CONTENT.padding, 12);
  assert.equal(HOST_POPOVER_CONTENT.gap, 8);
});

test("raw canvas without header or footer leaves no empty padded rows", () => {
  const el = popoverCanvas(deps, true)({ children: "B" }) as El;
  assert.deepEqual(el.children.filter(Boolean).length, 1);
});

test("contentStyle merges into the scroller content", () => {
  const el = popoverCanvas(deps, true)({ children: "B", contentStyle: { padding: 16 } }) as El;
  const scroller = el.children[1] as El;
  assert.deepEqual((scroller.props as { contentContainerStyle: unknown }).contentContainerStyle, { padding: 16, gap: 8 });
});
