// call-plugin: a cross-plugin call is ok, absent or unknown, and "couldn't ask" never reads as "has nothing".
import test from "node:test";
import assert from "node:assert/strict";
import { pluginCaller, classifyPluginError, PluginUnreachableError } from "../call-plugin/index.ts";

const notAvailable = (id: string) => new Error(`Plugin is not available: ${id}`);
const noRpc = (id: string, m: string) => new Error(`Plugin ${id} does not contribute RPC ${m}`);

test("an answer is ok with the plugin's value", async () => {
  const call = pluginCaller(async (id, m, input) => ({ id, m, input }));
  assert.deepEqual(await call("other", "other.read", { a: 1 }), { status: "ok", value: { id: "other", m: "other.read", input: { a: 1 } } });
});

test("a missing plugin is absent (not installed); an older one is absent (no method)", async () => {
  assert.deepEqual(await pluginCaller(async (id) => { throw notAvailable(id); })("other", "other.read", {}), { status: "absent", reason: "not-installed" });
  assert.deepEqual(await pluginCaller(async (id, m) => { throw noRpc(id, m); })("other", "other.read", {}), { status: "absent", reason: "no-method" });
});

test("a slow plugin is unknown after the budget, never absent", async () => {
  // A real caller's socket keeps the process alive while it waits; this ref'd timer stands in for it (the budget timer
  // is unref'd, so with nothing else pending Node 22's runner would end the file before the budget runs out).
  const call = pluginCaller(() => new Promise(resolve => setTimeout(resolve, 300)));
  const result = await call("other", "other.read", {}, { timeoutMs: 20 });
  assert.equal(result.status, "unknown");
  assert.equal(result.status === "unknown" && result.reason, "timeout");
});

test("no connection is unknown: thrown by invoke, or an error while the socket is down", async () => {
  const thrown = await pluginCaller(async () => { throw new PluginUnreachableError("not connected"); })("other", "m", {});
  assert.deepEqual(thrown, { status: "unknown", reason: "unreachable", message: "not connected" });
  const dropped = await pluginCaller(async () => { throw new Error("socket closed"); }, { isConnected: () => false })("other", "m", {});
  assert.equal(dropped.status === "unknown" && dropped.reason, "unreachable");
});

test("the plugin's own failure is unknown (error), so the caller keeps its own behavior", async () => {
  const result = await pluginCaller(async () => { throw new Error("input is invalid"); })("other", "m", {});
  assert.deepEqual(result, { status: "unknown", reason: "error", message: "input is invalid" });
});

test("absent is remembered for its TTL, per plugin or per method; unknown is never remembered", async () => {
  let t = 0, calls = 0;
  const call = pluginCaller(async (id, m) => { calls++; if (id === "gone") throw notAvailable(id); if (m === "old.new") throw noRpc(id, m); throw new Error("boom"); }, { absentTtlMs: 1000, now: () => t });
  await call("gone", "a", {}); await call("gone", "b", {});
  assert.equal(calls, 1, "a missing plugin isn't asked again for any method");
  await call("old", "old.new", {}); await call("old", "old.new", {}); await call("old", "old.other", {});
  assert.equal(calls, 3, "a too-old plugin is remembered for that method only");
  await call("flaky", "m", {}); await call("flaky", "m", {});
  assert.equal(calls, 5, "errors are asked again");
  t = 1001; await call("gone", "a", {});
  assert.equal(calls, 6, "asks again after the TTL");
});

test("classifyPluginError sorts errors a plugin makes itself", () => {
  assert.deepEqual(classifyPluginError(notAvailable("x")), { status: "absent", reason: "not-installed" });
  assert.deepEqual(classifyPluginError(noRpc("x", "y")), { status: "absent", reason: "no-method" });
  assert.equal(classifyPluginError(new Error("nope"), false).status, "unknown");
});
