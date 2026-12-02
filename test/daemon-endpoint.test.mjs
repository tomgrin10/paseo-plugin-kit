// daemon-endpoint: every way Paseo can listen reaches one endpoint, for the WebSocket and the HTTP reads alike.
// Both plugins that use it once built ws://${listen}/ws and opened it with Node's built-in WebSocket, so a daemon on a
// UNIX socket (or a listener list, or a bare port) was never reached, and the failure wasn't logged.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import * as ep from "../daemon-endpoint/index.mjs";

const ipv6 = await new Promise(r => { const s = createServer(); s.once("error", () => r(false)); s.listen(0, "::1", () => s.close(() => r(true))); });

/** A stand-in daemon: /api/status over HTTP and a WebSocket on /ws, on one listener. */
async function fakeDaemon(listenArgs) {
  const opened = [];
  const server = createServer((req, res) => {
    if (req.url === "/api/status") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ serverId: "srv-example" })); return; }
    res.statusCode = 404; res.end();
  });
  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", (_socket, req) => opened.push(req.url));
  await new Promise((r, j) => { server.once("error", j); server.listen(...listenArgs, r); });
  const address = server.address();
  return { opened, port: typeof address === "object" ? address.port : null, async close() { for (const c of wss.clients) c.terminate(); await new Promise(r => wss.close(() => r())); await new Promise(r => server.close(() => r())); } };
}
const openWith = (factory, url) => new Promise((resolve, reject) => {
  const socket = factory(url, { headers: { "x-check": "1" } });
  socket.once("open", () => { socket.close(); resolve(); });
  socket.once("error", reject);
});

test("endpointFromListen: every form Paseo accepts", () => {
  const home = "/home/user";
  const cases = [
    [undefined, "ws://127.0.0.1:6767/ws", null],
    ["", "ws://127.0.0.1:6767/ws", null],
    ["127.0.0.1:6767", "ws://127.0.0.1:6767/ws", null],
    ["6767", "ws://127.0.0.1:6767/ws", null],
    [":6767", "ws://127.0.0.1:6767/ws", null],
    ["0.0.0.0:7000", "ws://0.0.0.0:7000/ws", null],
    ["[::1]:6767", "ws://[::1]:6767/ws", null],
    ["::1:6767", "ws://[::1]:6767/ws", null],
    ["127.0.0.1:6767, 100.64.0.1:6767", "ws://127.0.0.1:6767/ws", null],
    ["/home/user/.paseo/paseo.sock", "ws+unix:///home/user/.paseo/paseo.sock:/ws", "/home/user/.paseo/paseo.sock"],
    ["~/.paseo/paseo.sock", "ws+unix:///home/user/.paseo/paseo.sock:/ws", "/home/user/.paseo/paseo.sock"],
    ["unix:///run/paseo.sock", "ws+unix:///run/paseo.sock:/ws", "/run/paseo.sock"],
    ["\\\\.\\pipe\\paseo", "ws://localhost/ws", "\\\\.\\pipe\\paseo"],
    ["pipe://\\\\.\\pipe\\paseo", "ws://localhost/ws", "\\\\.\\pipe\\paseo"],
  ];
  for (const [listen, url, socketPath] of cases) {
    const e = ep.endpointFromListen(listen, home);
    assert.equal(e.url, url, `url for ${listen}`);
    assert.equal(e.socketPath, socketPath, `socketPath for ${listen}`);
  }
  assert.equal(ep.endpointFromUrl("ws+unix://~/p.sock:/ws", home).socketPath, "/home/user/p.sock");
  assert.equal(ep.endpointFromUrl("wss://alice:secret@dev-box.example:443/ws?token=x").address, "wss://dev-box.example:443/ws", "no credentials or query in what gets logged");
  assert.equal(ep.endpointFromUrl("wss://dev-box.example/ws").httpOrigin, "https://dev-box.example");
  assert.equal(ep.resolveEndpoint("/run/paseo.sock", { PASEO_DAEMON_URL: "ws://127.0.0.1:9/ws" }, home).url, "ws://127.0.0.1:9/ws", "the override wins");
  assert.equal(ep.resolveEndpoint("/run/paseo.sock", {}, home).socketPath, "/run/paseo.sock");
});

test("every listener form reaches a real WebSocket and HTTP server through one endpoint", async t => {
  const root = await mkdtemp(join(tmpdir(), "kit-ep-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const forms = [
    ["host:port", [0, "127.0.0.1"], d => `127.0.0.1:${d.port}`],
    ["bare port", [0, "127.0.0.1"], d => `${d.port}`],
    ["listener list", [0, "127.0.0.1"], d => `127.0.0.1:${d.port},127.0.0.1:1`],
    ["socket path", [join(root, "a.sock")], () => join(root, "a.sock")],
    ["unix://", [join(root, "b.sock")], () => `unix://${join(root, "b.sock")}`],
    ["~ socket", [join(root, "c.sock")], () => "~/c.sock"],
    ...(ipv6 ? [["IPv6", [0, "::1"], d => `[::1]:${d.port}`]] : []),
  ];
  for (const [name, listenArgs, listen] of forms) {
    const daemon = await fakeDaemon(listenArgs);
    try {
      const endpoint = ep.endpointFromListen(listen(daemon), root);
      await openWith(ep.webSocketFactory(WebSocket, endpoint), endpoint.url);
      assert.deepEqual(daemon.opened, ["/ws"], `${name}: the WebSocket reached the daemon`);
      const status = await ep.daemonHttpGet(endpoint, "/api/status", 2000);
      assert.equal(status.status, 200, `${name}: /api/status answered`);
      assert.equal(JSON.parse(status.body).serverId, "srv-example");
    } finally { await daemon.close(); }
  }
  // DaemonClient's default, Node's built-in WebSocket, cannot open a socket: why the factory exists.
  assert.throws(() => new globalThis.WebSocket(ep.endpointFromListen(join(root, "a.sock")).url), /ws\+unix|ws: or wss:|scheme|protocol/i);
});

test("findWebSocket resolves ws beside a client, tries each base, and is null when none has it", async t => {
  const root = await mkdtemp(join(tmpdir(), "kit-ep-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const here = new URL("../package.json", import.meta.url).pathname;
  assert.equal(ep.findWebSocket([() => { throw new Error("no client"); }, () => here]), WebSocket);
  await mkdir(join(root, "empty"), { recursive: true });
  await writeFile(join(root, "empty", "x.js"), "");
  assert.equal(ep.findWebSocket([() => join(root, "empty", "x.js")]), null);
});

test("failureLog logs a cause once, again after opened() or a new cause; describeConnectFailure names where and why", () => {
  const lines = [];
  const log = ep.failureLog(l => lines.push(l));
  const endpoint = ep.endpointFromListen("/run/paseo.sock");
  for (let i = 0; i < 5; i++) log.failed(ep.describeConnectFailure(endpoint, new Error("connect ENOENT /run/paseo.sock")));
  assert.deepEqual(lines, ["can't connect to Paseo at /run/paseo.sock: connect ENOENT /run/paseo.sock"]);
  log.failed(ep.describeConnectFailure(endpoint, new Error("Password required")));
  assert.equal(lines.length, 2);
  log.opened();
  log.failed(ep.describeConnectFailure(endpoint, new Error("Password required")));
  assert.equal(lines.length, 3);
  assert.equal(ep.describeConnectFailure(ep.endpointFromUrl("ws://u:p@dev-box:1/ws"), new Event("error")), "can't connect to Paseo at ws://dev-box:1/ws: unknown error");
  assert.equal(ep.describeConnectFailure(endpoint, ""), "can't connect to Paseo at /run/paseo.sock: unknown error");
});
