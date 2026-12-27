// Where a plugin's own daemon connection goes, for every way Paseo can listen, and how it reports a failure.
//
// `daemon.listen` takes the forms Paseo's own `parseListenString` does: a socket path (`/...`, `~/...`, `unix://...`), a
// Windows pipe (`\\.\pipe\...`, `pipe://...`), a bare port, `host:port`, `[v6]:port`, and a comma list whose first entry is
// the main listener. A plugin builds its DaemonClient (`url` plus `webSocketFactory`) and its plain HTTP reads
// (`daemonHttpGet`) from the one endpoint, so a form works for both or neither.
//
// Plain JavaScript (types in index.d.mts) so it runs anywhere a plugin's code does: Paseo's plugin compiler, a
// standalone bridge script, `node` with no flags.
import { createRequire } from "node:module";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { uptime } from "node:os";
import { join } from "node:path";

export const DEFAULT_LISTEN = "127.0.0.1:6767";
export const CLIENT_SPECIFIER = ["@getpaseo", "client", "internal", "daemon-client"].join("/");

const bracket = host => (host.includes(":") && !host.startsWith("[") ? `[${host}]` : host);

/** The socket or pipe a listen value names, or null for TCP. Same rules as Paseo's `parseSocketTarget`. */
function socketTarget(listen, home) {
  if (listen.startsWith("\\\\.\\pipe\\")) return { path: listen, pipe: true };
  if (listen.startsWith("pipe://")) return { path: listen.slice("pipe://".length), pipe: true };
  const path = listen.startsWith("unix://") ? listen.slice("unix://".length) : listen.startsWith("/") || listen.startsWith("~") ? listen : null;
  return path === null ? null : { path: home ? path.replace(/^~(?=[/\\]|$)/, home) : path, pipe: false };
}

function socketEndpoint(path, pipe) {
  // Paseo's CLI addresses a pipe as ws://localhost/ws plus the path; a UNIX socket needs ws+unix.
  return { url: pipe ? "ws://localhost/ws" : `ws+unix://${path}:/ws`, socketPath: path, httpOrigin: "http://localhost", address: path };
}

/** The endpoint for a `daemon.listen` value (undefined or blank is Paseo's default). `home` expands a leading `~`. */
export function endpointFromListen(listen, home) {
  const raw = (typeof listen === "string" ? listen.trim() : "") || DEFAULT_LISTEN;
  const socket = socketTarget(raw, home);
  if (socket) return socketEndpoint(socket.path, socket.pipe);
  const main = raw.split(",", 1)[0].trim();
  let hostPort;
  if (/^\d+$/.test(main)) hostPort = `127.0.0.1:${main}`;
  else {
    const colon = main.lastIndexOf(":");
    if (colon < 0) throw new Error(`daemon.listen is not an address this plugin understands: ${main}`);
    const host = main.slice(0, colon).replace(/^\[(.*)\]$/, "$1") || "127.0.0.1";
    hostPort = `${bracket(host)}:${main.slice(colon + 1)}`;
  }
  return { url: `ws://${hostPort}/ws`, socketPath: null, httpOrigin: `http://${hostPort}`, address: hostPort };
}

/** A URL without credentials, query or fragment, for a log line or an error. */
export function safeAddress(url) {
  return String(url).replace(/\/\/[^/@]*@/, "//").replace(/[?#].*$/, "");
}

/** The endpoint for a `PASEO_DAEMON_URL`-style URL: `ws://`/`wss://` as given, or `ws+unix://<path>:/ws`. */
export function endpointFromUrl(url, home) {
  if (url.startsWith("ws+unix://")) {
    const path = url.slice("ws+unix://".length).replace(/:\/ws$/, "");
    return socketEndpoint(home ? path.replace(/^~(?=[/\\]|$)/, home) : path, false);
  }
  let httpOrigin = "http://127.0.0.1:6767";
  try {
    const parsed = new URL(url);
    httpOrigin = `${parsed.protocol === "wss:" ? "https:" : "http:"}//${parsed.host}`;
  } catch {
    // An invalid URL fails at connect, with the client's own reason.
  }
  return { url, socketPath: null, httpOrigin, address: safeAddress(url) };
}

/** `env.PASEO_DAEMON_URL` when set, else `daemon.listen`. */
export function resolveEndpoint(listen, env, home) {
  const override = env?.PASEO_DAEMON_URL;
  return override ? endpointFromUrl(override, home) : endpointFromListen(listen, home);
}

/**
 * The `ws` package Paseo's client ships with, or null. Node's built-in WebSocket (DaemonClient's default) cannot open a
 * UNIX socket or a pipe. `bases` are tried in order, each a function returning a path to resolve `ws` from; the
 * default is Paseo's client as Paseo's plugin runner (`process.argv[1]`) resolves it. Inside a plugin process the
 * plugin's own `require.resolve` does not find the host's client, so don't rely on it alone.
 */
export function findWebSocket(bases = [() => createRequire(process.argv[1]).resolve(CLIENT_SPECIFIER)]) {
  for (const base of bases) {
    try {
      const ws = createRequire(base())("ws");
      return ws.WebSocket ?? ws;
    } catch {
      // Next base.
    }
  }
  return null;
}

/** DaemonClient's `webSocketFactory`: the `ws` package, given the socket path for a socket or pipe. */
export function webSocketFactory(WebSocket, endpoint) {
  return (url, options) =>
    new WebSocket(url, options?.protocols, {
      headers: options?.headers,
      ...(endpoint.socketPath ? { socketPath: endpoint.socketPath } : {}),
      maxPayload: 100 * 1024 * 1024,
    });
}

// How a plugin gets in: Paseo's own order, for a host with a password as for one without.
//
// 1. The owner socket. Paseo 0.22+ opens one for the user it runs as and names it in its lock (`paseo.pid`). It asks for
//    nothing there. With `daemon.auth.password` set, TCP takes only the password.
// 2. A password the environment names: `PASEO_PASSWORD`, else the file at `PASEO_PASSWORD_FILE`.
// 3. The home's `local-credential`, which Paseo wrote before 0.22 and rewrites at every start.
//
// 1 and 3 count only while the lock says that this home's daemon listens at the very address being dialled, so a
// credential never goes to another program on the same port, and a lock left behind redirects nobody.

/** What a numeric bind covers within its own family. A hostname, or the other family, may reach another listener. */
const COVERS = { "0.0.0.0": ["127.0.0.1"], "[::]": ["[::1]"] };
const NUMERIC = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/;
function tcpTarget(endpoint) {
  try {
    const { protocol, hostname, port } = new URL(endpoint.url);
    return protocol === "ws:" && NUMERIC.test(hostname) ? { host: hostname, port: port || "80" } : null;
  } catch { return null; }
}
function covers(listen, dialled) {
  const path = listen.startsWith("unix://") ? listen.slice("unix://".length) : listen;
  if (path.startsWith("/") || dialled.socketPath) return path.startsWith("/") && dialledPath(dialled) === path;
  // The lock writes TCP as host:port. A bare word there is a relative socket's name, never a port.
  if (!listen.includes(":")) return false;
  const bound = tcpTarget(endpointFromListen(listen)), to = tcpTarget(dialled);
  return Boolean(bound && to && bound.port === to.port && (bound.host === to.host || COVERS[bound.host]?.includes(to.host)));
}
/** The path `ws` really dials for a socket endpoint: it reads the URL again and cuts it at a colon. */
function dialledPath(endpoint) {
  if (!endpoint.socketPath) return null;
  try { const url = new URL(`ws+unix://${endpoint.socketPath}:/ws`); return (url.pathname + url.search).split(":")[0]; } catch { return null; }
}

const json = path => { try { const v = JSON.parse(readFileSync(path, "utf8")); return v && typeof v === "object" ? v : null; } catch { return null; } };
const optional = (value, type) => value === undefined || typeof value === type;
/** The home's lock, only while it names the address being dialled. */
function lockFor(home, endpoint) {
  const lock = json(join(home, "paseo.pid"));
  return lock && typeof lock.listen === "string" && lock.listen.trim() && covers(lock.listen, endpoint) ? lock : null;
}
/** Paseo's isStampedProcessRunning: written during this boot, and its process is there. */
function stampedRunning({ pid, bootId, startedAt }) {
  if (!Number.isInteger(pid) || pid <= 0) return false; // 0 and below would ask about a process group
  let boot = null;
  try { boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() || null; } catch { /* not Linux */ }
  if (typeof bootId === "string" && bootId && boot) { if (bootId !== boot) return false; }
  else if (!(Date.parse(startedAt) >= Date.now() - uptime() * 1000 - 5000)) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; }
}
/** Paseo's parsePidLockInfo and isPidLockOwnerRunning: a lock of another shape, another boot or a gone process counts for nothing. */
function lockRunning(lock) {
  return typeof lock.startedAt === "string" && typeof lock.hostname === "string" && Number.isFinite(lock.uid)
    && optional(lock.bootId, "string") && optional(lock.ownerEndpoint, "string") && (optional(lock.serverId, "string") || lock.serverId === null)
    && optional(lock.desktopManaged, "boolean") && [undefined, true].includes(lock.heartbeat) && stampedRunning(lock);
}
/** Paseo's withWorkerOwnerEndpoint: after an update in place an older supervisor's lock names no socket, so its 0.22 worker does. */
function workerOwnerEndpoint(home, lock) {
  if (typeof lock.serverId !== "string" || !lock.serverId) return null;
  const record = json(join(home, "worker-owner-endpoint.json"));
  return record && typeof record.startedAt === "string" && optional(record.bootId, "string") && record.supervisorPid === lock.pid && record.serverId === lock.serverId && stampedRunning(record) ? record.ownerEndpoint : null;
}

/** The owner socket or pipe of the daemon at `endpoint`, taken literally, or null. */
export function ownerEndpointFor(home, endpoint) {
  const lock = lockFor(home, endpoint);
  if (!lock || !lockRunning(lock)) return null;
  const owner = lock.ownerEndpoint || workerOwnerEndpoint(home, lock);
  return typeof owner === "string" && (owner.startsWith("/") || owner.startsWith("\\\\.\\pipe\\")) ? owner : null;
}
/** The home's `local-credential` for the daemon at `endpoint`, or null. */
export function localCredentialFor(home, endpoint) {
  if (!lockFor(home, endpoint)) return null;
  try { const token = readFileSync(join(home, "local-credential"), "utf8").trim(); return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null; } catch { return null; }
}
/** The password the environment names, or null. Throws when `PASEO_PASSWORD_FILE` can't be read. */
export function daemonPassword(env = process.env) {
  if (env.PASEO_PASSWORD) return env.PASEO_PASSWORD;
  return (env.PASEO_PASSWORD_FILE && readFileSync(env.PASEO_PASSWORD_FILE, "utf8").trim()) || null;
}

/**
 * What a DaemonClient needs to get in at `endpoint`, ready to spread into its options: `url`, `webSocketFactory`, and the
 * password or local credential where one is needed. Ask again for every connect: Paseo's socket and token change when it
 * restarts. `WebSocket` is `findWebSocket()`'s; without it only TCP works, and never the owner socket.
 */
export function daemonAccess(WebSocket, { home, endpoint, env = process.env }) {
  const owner = WebSocket ? ownerEndpointFor(home, endpoint) : null;
  // The path as it is, as Paseo's own client dials it: in a ws+unix URL a space, a colon or a pipe's name would change it.
  if (owner) return { url: "ws://localhost/ws", webSocketFactory: (_url, options) => new WebSocket("ws://localhost/ws", options?.protocols, { headers: options?.headers, createConnection: () => connect(owner), maxPayload: 100 * 1024 * 1024 }) };
  const password = daemonPassword(env);
  return { url: endpoint.url, ...(WebSocket ? { webSocketFactory: webSocketFactory(WebSocket, endpoint) } : {}), ...(password ? { password } : { localCredential: () => localCredentialFor(home, endpoint) ?? undefined }) };
}

/** A failed connect as one line: where (no credentials) and the client's own reason. */
export function describeConnectFailure(endpoint, error) {
  // An Error, a bare string, or an event-like object with a message; anything else (an ErrorEvent with no message) is unknown.
  const raw = typeof error === "string" ? error : typeof error?.message === "string" ? error.message : "";
  const reason = raw.replace(/\s+/g, " ").trim().slice(0, 300);
  return `can't connect to Paseo at ${endpoint.address}: ${reason || "unknown error"}`;
}

/**
 * Logs a connection failure once per cause: `failed(line)` logs a line that differs from the last one logged,
 * `opened()` forgets it, so the next outage is logged again. A reconnect loop stays quiet while the cause holds.
 */
export function failureLog(log = line => console.error(line)) {
  let last = null;
  return {
    failed(line) { if (line !== last) { last = line; log(line); } },
    opened() { last = null; },
  };
}

/** GET one of the daemon's plain HTTP endpoints (`/api/status`, `/api/health`) over the endpoint. */
export function daemonHttpGet(endpoint, path, timeoutMs) {
  return new Promise((resolve, reject) => {
    const origin = new URL(endpoint.httpOrigin);
    const request = origin.protocol === "https:" ? httpsRequest : httpRequest;
    const req = request(
      endpoint.socketPath
        ? { socketPath: endpoint.socketPath, path, method: "GET", headers: { host: "localhost" } }
        : { protocol: origin.protocol, hostname: origin.hostname.replace(/^\[(.*)\]$/, "$1"), port: origin.port || undefined, path, method: "GET" },
      res => {
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
    req.end();
  });
}
