// daemonAccess: how a plugin gets in, on a Paseo with a password and on one without. Every id and key is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { hostname, tmpdir, uptime } from "node:os";
import { join } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { daemonAccess, endpointFromListen, endpointFromUrl, localCredentialFor, ownerEndpointFor } from "../daemon-endpoint/index.mjs";

const TOKEN = "a".repeat(43), LISTEN = "127.0.0.1:6767", at = endpointFromListen(LISTEN);
const now = () => new Date().toISOString();
const lock = (o = {}) => ({ pid: process.pid, startedAt: now(), hostname: hostname(), uid: 1000, listen: LISTEN, serverId: "srv-example", ...o });
async function home(t, files) {
  const dir = await mkdtemp(join(tmpdir(), "kit-access-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [name, v] of Object.entries(files)) await writeFile(join(dir, name), typeof v === "string" ? v : JSON.stringify(v));
  return dir;
}
const access = (dir, env = {}, endpoint = at, ws = WebSocket) => { const { webSocketFactory, localCredential, ...rest } = daemonAccess(ws, { home: dir, endpoint, env }); return { ...rest, token: localCredential?.() }; };

test("the owner socket wins, and nothing secret goes there", async t => {
  const dir = await home(t, { "paseo.pid": lock({ ownerEndpoint: "/run/example/owner.sock" }), "local-credential": TOKEN });
  assert.deepEqual(access(dir, { PASEO_PASSWORD: "example" }), { url: "ws://localhost/ws", token: undefined });
  // A password file that can't be read doesn't matter then.
  assert.equal(access(dir, { PASEO_PASSWORD_FILE: join(dir, "none") }).url, "ws://localhost/ws");
});

test("it really opens there, at a path with a space and a colon", async t => {
  const dir = await home(t, {}), path = join(dir, "own er:1.sock"), server = createServer(), wss = new WebSocketServer({ server, path: "/ws" });
  await new Promise(r => server.listen(path, r));
  t.after(async () => { for (const c of wss.clients) c.terminate(); await new Promise(r => server.close(r)); });
  await writeFile(join(dir, "paseo.pid"), JSON.stringify(lock({ ownerEndpoint: path })));
  const a = daemonAccess(WebSocket, { home: dir, endpoint: at, env: {} }), socket = a.webSocketFactory(a.url);
  await new Promise((ok, no) => { socket.once("open", ok); socket.once("error", no); });
  socket.close();
});

test("without that socket: the environment's password, else the home's credential", async t => {
  const dir = await home(t, { "paseo.pid": lock(), "local-credential": `${TOKEN}\n`, pw: "from-file\n" });
  assert.deepEqual(access(dir), { url: at.url, token: TOKEN });
  assert.deepEqual(access(dir, { PASEO_PASSWORD: "example" }), { url: at.url, password: "example", token: undefined });
  assert.equal(access(dir, { PASEO_PASSWORD_FILE: join(dir, "pw") }).password, "from-file");
  assert.throws(() => access(dir, { PASEO_PASSWORD_FILE: join(dir, "none") }), /ENOENT/);
  assert.deepEqual(access(await home(t, {})), { url: at.url, token: undefined });
});

test("a lock that isn't alive, or isn't a lock, redirects nobody", async t => {
  const owner = { ownerEndpoint: "/run/example/owner.sock" };
  for (const [what, l] of [["a gone process", lock({ ...owner, pid: 2 ** 22 + 1 })], ["a process group", lock({ ...owner, pid: 0 })], ["another boot", lock({ ...owner, bootId: "00000000-0000-0000-0000-000000000000", startedAt: "2020-01-01T00:00:00Z" })],
    ["before this boot", lock({ ...owner, startedAt: new Date(Date.now() - uptime() * 1000 - 60_000).toISOString() })], ["no time", lock({ ...owner, startedAt: "x" })], ["no host", lock({ ...owner, hostname: undefined })], ["a relative path", lock({ ownerEndpoint: "owner.sock" })], ["not JSON", "{"]])
    assert.equal(ownerEndpointFor(await home(t, { "paseo.pid": l }), at), null, what);
  assert.equal(ownerEndpointFor(await home(t, { "paseo.pid": lock({ ownerEndpoint: "\\\\.\\pipe\\example" }) }), at), "\\\\.\\pipe\\example");
});

test("only for the address the lock names", async t => {
  const dir = await home(t, { "local-credential": TOKEN });
  const says = async (listen, url) => { await writeFile(join(dir, "paseo.pid"), JSON.stringify(lock({ listen, ownerEndpoint: "/run/example/owner.sock" }))); const e = endpointFromUrl(url); const got = ownerEndpointFor(dir, e) !== null; assert.equal(localCredentialFor(dir, e) !== null, got); return got; };
  for (const [listen, url, want] of [
    [LISTEN, "ws://127.0.0.1:6767/ws", true], ["0.0.0.0:6767", "ws://127.0.0.1:6767/ws", true], ["[::]:6767", "ws://[::1]:6767/ws", true], ["127.0.0.1:80", "ws://127.0.0.1/ws", true],
    ["/run/example/paseo.sock", "ws+unix:///run/example/paseo.sock:/ws", true], ["unix:///run/example/paseo.sock", "ws+unix:///run/example/paseo.sock:/ws", true],
    [LISTEN, "ws://127.0.0.1:6768/ws", false], [LISTEN, "wss://127.0.0.1:6767/ws", false], [LISTEN, "ws://localhost:6767/ws", false], [LISTEN, "ws://192.0.2.7:6767/ws", false], ["[::]:6767", "ws://127.0.0.1:6767/ws", false],
    ["6767", "ws://127.0.0.1:6767/ws", false], [" ", "ws://127.0.0.1:6767/ws", false], ["/run/example/other.sock", "ws+unix:///run/example/paseo.sock:/ws", false], ["/run/example/a b.sock", "ws+unix:///run/example/a b.sock:/ws", false], [LISTEN, "not a url", false],
  ]) assert.equal(await says(listen, url), want, `${listen} for ${url}`);
});

test("after an update in place the worker names the socket", async t => {
  const record = { pid: process.pid, startedAt: now(), supervisorPid: process.pid, serverId: "srv-example", ownerEndpoint: "/run/example/worker.sock" };
  const of = async (l, r) => ownerEndpointFor(await home(t, { "paseo.pid": l, "worker-owner-endpoint.json": r }), at);
  assert.equal(await of(lock(), record), "/run/example/worker.sock");
  assert.equal(await of(lock({ ownerEndpoint: "/run/example/owner.sock" }), record), "/run/example/owner.sock");
  for (const [what, r] of [["another supervisor", { ...record, supervisorPid: 1 }], ["another server", { ...record, serverId: "srv-other" }], ["a gone worker", { ...record, pid: 2 ** 22 + 1 }]]) assert.equal(await of(lock(), r), null, what);
  assert.equal(await of(lock({ serverId: null }), record), null);
});

test("without the ws package only the address itself is dialled", async t => {
  const dir = await home(t, { "paseo.pid": lock({ ownerEndpoint: "/run/example/owner.sock" }), "local-credential": TOKEN });
  assert.deepEqual(access(dir, {}, at, null), { url: at.url, token: TOKEN });
});
