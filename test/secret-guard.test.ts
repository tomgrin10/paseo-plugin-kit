import { strict as assert } from "node:assert";
import { connect } from "node:net";
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { createSecretStore, guardSocketPath, HOOK_MARKER, HOOK_MATCHER, installInto, reconcileSettings, SecretGuard } from "../secret-core/index.ts";

const VALUE = "sk_test_example1234567890";
let dir: string;
before(async () => { dir = await mkdtemp(join(tmpdir(), "paseo-secret-guard-")); });
after(() => rm(dir, { recursive: true, force: true }));

const ask = (socket: string, call: unknown) => new Promise<{ allow: boolean; reason?: string }>((done, fail) => {
  const s = connect(socket);
  let reply = "";
  s.on("connect", () => s.end(JSON.stringify(call)));
  s.on("data", d => { reply += d; });
  s.on("end", () => done(JSON.parse(reply)));
  s.on("error", fail);
});

describe("settings.json entry", () => {
  const others = { model: "opus", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node other.mjs # someone-else" }] }], Stop: [{ hooks: [{ type: "command", command: "node stop.mjs" }] }] } };

  test("adds one entry with the guard's matcher, keeps every other hook, is idempotent and removable", () => {
    const once = reconcileSettings(others, "/home/user/.paseo/secrets/guard-hook.mjs", "/home/user");
    assert.deepEqual(reconcileSettings(once, "/home/user/.paseo/secrets/guard-hook.mjs", "/home/user"), once);
    const mine = once.hooks!.PreToolUse.at(-1)!;
    assert.equal(mine.matcher, HOOK_MATCHER);
    assert.ok(String(mine.hooks![0].command).endsWith(HOOK_MARKER));
    assert.deepEqual(reconcileSettings(once, null, "/home/user"), others);
  });

  test("installInto writes through a symlinked settings file and skips one it can't parse", async () => {
    const config = join(dir, "claude-account");
    await mkdir(config, { recursive: true });
    const real = join(dir, "dotfiles-settings.json");
    await writeFile(real, JSON.stringify(others));
    await symlink(real, join(config, "settings.json"));
    const script = join(dir, "secrets", "guard-hook.mjs");
    assert.equal(await installInto(join(config, "settings.json"), script, { storeRoot: join(dir, "secrets") }), "changed");
    assert.equal(await installInto(join(config, "settings.json"), script, { storeRoot: join(dir, "secrets") }), "unchanged");
    assert.ok((await lstat(join(config, "settings.json"))).isSymbolicLink());
    assert.equal(await readlink(join(config, "settings.json")), real);
    assert.equal(await installInto(join(config, "settings.json"), null, { storeRoot: join(dir, "secrets") }), "changed");
    assert.deepEqual(JSON.parse(await readFile(real, "utf8")), others);
    await writeFile(join(dir, "broken.json"), "{ not json");
    assert.equal(await installInto(join(dir, "broken.json"), script, { storeRoot: join(dir, "secrets") }), "skipped");
  });

  test("a store under the temp dir never writes a settings file outside it", async () => {
    const outside = join(process.cwd(), ".not-written.json");
    assert.equal(await installInto(outside, join(dir, "x.mjs"), { storeRoot: join(dir, "secrets") }), "skipped");
    await assert.rejects(stat(outside));
  });
});

describe("SecretGuard", () => {
  test("one holder per root: it serves the socket and the rules; the other plugin does neither until the lease is freed", async () => {
    const root = join(dir, "shared", "secrets");
    const store = createSecretStore({ root });
    const a = new SecretGuard({ pluginId: "plugin-a", store, paseoHome: join(dir, "paseo") });
    const b = new SecretGuard({ pluginId: "plugin-b", store: createSecretStore({ root }), paseoHome: join(dir, "paseo") });
    await a.start(); await b.start();
    assert.equal(a.holds, true);
    assert.equal(b.holds, false);
    assert.match(a.rules()!, /secrets/);
    assert.equal(b.rules(), null);
    assert.equal((await b.status()).state, "other-plugin");
    assert.equal((await a.status()).state, "idle", "nothing to guard yet: no hook");
    await a.stop();
    await b.tick();
    assert.equal(b.holds, true, "takes over once the lease is released");
    await b.stop();
  });

  test("the socket refuses a Read of a secret file and allows anything else", async () => {
    const root = join(dir, "socket", "secrets");
    const store = createSecretStore({ root });
    const g = new SecretGuard({ pluginId: "plugin-a", store, paseoHome: join(dir, "paseo") });
    await g.start();
    const ref = await store.write({ name: "STRIPE_SECRET_KEY", value: VALUE, owner: {}, ttlMs: 60_000, source: "agent-request" });
    await g.sync();
    const socket = await guardSocketPath(root, "plugin-a");
    const denied = await ask(socket, { tool: "Read", input: { file_path: ref.path } });
    assert.equal(denied.allow, false);
    assert.match(denied.reason!, /STRIPE_SECRET_KEY/);
    assert.ok(!denied.reason!.includes(VALUE));
    assert.equal((await ask(socket, { tool: "Read", input: { file_path: join(dir, "other.txt") } })).allow, true);
    assert.equal((await ask(socket, { tool: "Bash", input: { command: `curl -H "Authorization: $(cat ${ref.path})" https://example.com` } })).allow, true);
    await g.stop();
    await assert.rejects(stat(socket), "the socket goes with the guard");
  });

  test("a stop during start leaves nothing behind: no socket listening, no lease, no timer", async () => {
    const root = join(dir, "race", "secrets");
    const store = createSecretStore({ root });
    // The lease claim is slow (a busy disk), so the plugin's stop lands while start() is still waiting on it.
    let release!: () => void;
    const claimed = new Promise<void>(done => { release = done; });
    const slow = { ...store, claimGuard: async (id: string, ttl?: number) => { await claimed; return store.claimGuard(id, ttl); } };
    const g = new SecretGuard({ pluginId: "plugin-a", store: slow, paseoHome: join(dir, "paseo") });
    const starting = g.start();
    const stopping = g.stop();
    release();
    await starting; await stopping;
    assert.equal(g.holds, false, "a stopped guard holds nothing");
    assert.equal(await store.guardHolder(), null, "the lease is free for another plugin");
    await assert.rejects(stat(await guardSocketPath(root, "plugin-a")), "no socket outlives the stop");
  });

  test("off: the guard never takes the lease", async () => {
    const store = createSecretStore({ root: join(dir, "off", "secrets") });
    const g = new SecretGuard({ pluginId: "plugin-a", store, paseoHome: join(dir, "paseo"), enabled: async () => false });
    await g.start();
    assert.equal(g.holds, false);
    assert.equal(await store.guardHolder(), null);
    await g.stop();
  });
});
