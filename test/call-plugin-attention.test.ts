// call-plugin/attention: items go to Follow-up's Needs you; only an ok answer takes them, and nothing polls.
import test from "node:test";
import assert from "node:assert/strict";
import { pluginCaller, type CallPlugin, type InvokePluginRpc } from "../call-plugin/index.ts";
import { AttentionReporter, type AttentionItem } from "../call-plugin/attention.ts";

type Kind = "present" | "absent" | "too-old" | "slow" | "broken" | "stopped" | "timed-out";
const followUp = (kind: Kind, sent: unknown[] = []): InvokePluginRpc => async (plugin, method, input) => {
  sent.push(input);
  if (kind === "absent") throw new Error(`Plugin is not available: ${plugin}`);
  if (kind === "too-old") throw new Error(`Plugin ${plugin} does not contribute RPC ${method}`);
  if (kind === "slow") return new Promise(resolve => setTimeout(() => resolve({ accepted: 0 }), 300));
  if (kind === "broken") throw new Error("Follow-up failed");
  if (kind === "stopped") throw new Error(`Request failed: Plugin stopped: ${plugin}`);
  if (kind === "timed-out") throw new Error(`Request failed: Plugin RPC timed out: ${plugin}.${method}`);
  return { accepted: (input as { items: unknown[] }).items.length, expiresAt: "2026-01-01T00:15:00Z" };
};
const item = (key: string): AttentionItem => ({ key, title: "Needs a look", severity: "warning" });
function timers() {
  const all: Array<{ ms: number; run: () => void; done: boolean }> = [];
  return { all, live: () => all.filter(t => !t.done), set: (run: () => void, ms: number) => { const t = { ms, run, done: false }; all.push(t); return { cancel: () => { t.done = true; } }; } };
}

test("present: taken, resent at half the TTL only while an item is open", async () => {
  const sent: unknown[] = [];
  const clock = timers();
  const r = new AttentionReporter({ source: "example", call: pluginCaller(followUp("present", sent)), ttlMs: 600_000, setTimer: clock.set });
  await r.update([]);
  assert.equal(sent.length, 1, "the first set always goes, clearing leftovers");
  assert.equal(clock.live().length, 0);
  await r.update([item("k")]);
  assert.deepEqual([...r.taken()], ["k"]);
  assert.deepEqual(sent[1], { source: "example", ttlMs: 600_000, items: [item("k")] });
  await r.update([item("k")]);
  assert.equal(sent.length, 2, "an unchanged set isn't sent again");
  const [due] = clock.live();
  assert.equal(due!.ms, 300_000);
  due!.done = true; due!.run();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(sent.length, 3, "resent before it expires");
  await r.update([]);
  assert.equal(r.taken().size, 0);
  assert.equal(clock.live().length, 0, "cleared: no more resends");
  r.stop();
});

test("hold stops the resends without clearing; the next update sends again", async () => {
  const sent: unknown[] = [];
  const clock = timers();
  const r = new AttentionReporter({ source: "example", call: pluginCaller(followUp("present", sent)), setTimer: clock.set });
  await r.update([item("k")]);
  r.hold();
  assert.equal(clock.live().length, 0);
  assert.equal(sent.length, 1, "nothing is sent to clear it");
  await r.update([item("k")]);
  assert.equal(sent.length, 2, "same set, sent again after a hold");
  r.stop();
});

for (const kind of ["absent", "too-old", "slow", "broken", "stopped", "timed-out"] as const) {
  test(`${kind}: nothing is taken`, async () => {
    const call: CallPlugin = (id, m, input) => pluginCaller(followUp(kind))(id, m, input, { timeoutMs: 20 });
    const r = new AttentionReporter({ source: "example", call, setTimer: () => ({ cancel() {} }) });
    await r.update([item("k")]);
    assert.equal(r.taken().size, 0);
    assert.equal(r.lastStatus, kind === "absent" || kind === "too-old" ? "absent" : "unknown");
    r.stop();
  });
}

test("a changed set stops naming the items it dropped at once, and onTaken hears each change", async () => {
  const heard: string[][] = [];
  const r = new AttentionReporter({ source: "example", call: pluginCaller(followUp("present")), onTaken: t => heard.push([...t]), setTimer: () => ({ cancel() {} }) });
  await r.update([item("a"), item("b")]);
  const next = r.update([item("a")]);
  assert.deepEqual([...r.taken()], ["a"], "b is not taken while the new set is in flight");
  await next;
  assert.deepEqual(heard, [["a", "b"], ["a"]]);
  r.stop();
});

test("an action's link, field and dismiss RPC go to Follow-up as written", async () => {
  const sent: Array<{ items: AttentionItem[] }> = [];
  const r = new AttentionReporter({ source: "example", call: pluginCaller(followUp("present", sent as unknown[])), setTimer: () => ({ cancel() {} }) });
  const withAction: AttentionItem = {
    ...item("sign-in:acme"),
    action: { label: "Sign in", plugin: "example", rpc: "signInLink", input: { id: "acme" }, opens: "link", field: { name: "callback", label: "Paste the address", placeholder: "Paste it here", secret: true, submitLabel: "Finish" }, dismissRpc: "cancelSignIn" },
  };
  await r.update([withAction]);
  assert.deepEqual(sent[0]!.items, [withAction]);
  r.stop();
});
