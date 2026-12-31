# paseo-plugin-kit

Tooling shared by Tom's Paseo plugins. The kit itself is CI-only: nothing installs it at runtime. Shared runtime modules reach users only as a copy each plugin vendors (see below).

**[How a plugin in this family looks](docs/plugin-guide.md)**: the repo, README, icon, About fields, release flow and listing every plugin should have, with the best current example of each.

- **`paseo-kit` bin**
  - `paseo-kit release-notes [--check] <tag> [--plugin-dir <dir>]` prints the GitHub release body. Betas are generated from the PRs merged since the previous tag. Stable and rc releases use a curated `release-notes/<version>.md`; `--check` fails when that file is missing.
  - `paseo-kit dist-tag [<version>]` prints the npm dist-tag to publish a version to, after asking npm: `latest` for a stable version, and for a prerelease while the package has no stable one, so `npm:<package>` installs the newest beta. From the first stable on, a prerelease goes to `beta`.
  - `paseo-kit check-dist-tag` waits up to 15 minutes for npm using direct no-cache registry reads and backoff capped at 30 seconds, then fails if the dist-tag is still wrong. A prerelease on `latest` fails immediately once there is a stable version.
  - `paseo-kit check-icon [--plugin-dir <dir>]` fails when the package wouldn't ship its manifest `icon` as a 256x256 PNG (no `icon`, a URL, left out of `files`, not a PNG, wrong size). It reads npm's own pack list. paseo.sh and Paseo show the pinned version's manifest icon, so a release without it shows a letter tile.
  - `paseo-kit other-plugins [--check] [--plugin-dir <dir>] [--readme <file>]` writes the README's shared Other plugins block (icon, name linked to the plugin page, one line, for every other plugin) from [`other-plugins/plugins.mjs`](other-plugins/plugins.mjs). Plugins vendor it (`paseo-kit vendor other-plugins scripts/other-plugins`) and run the copy with `npm run readme:other-plugins`; see the [guide](docs/plugin-guide.md#other-plugins-shared-block).
  - `paseo-kit vendor <module> <dir>` copies a shared runtime module into a plugin; `paseo-kit vendor --check <module> <dir>` fails when that copy differs from the kit version the plugin pins.
- **Reusable workflow** `.github/workflows/publish-npm.yml` (`workflow_call`): checks the tag is on main and matches package.json, requires curated notes and the plugin icon (`check-icon`), then publishes with trusted publishing to the right dist-tag. It verifies package integrity and dist-tags together within one 15-minute deadline after publication or on a rerun, then creates or updates the GitHub release. It runs the kit's release tools from its own commit, so the tag in `uses:` alone says which rules a release follows. `dry-run: true` does everything except publishing and the GitHub release.

## Use it in a plugin

```jsonc
// package.json
"devDependencies": { "paseo-plugin-kit": "github:tomgrin10/paseo-plugin-kit#v0.2.0" }
```

```yaml
# .github/workflows/publish-npm.yml (keep this filename: npm's trusted publisher names it)
name: Publish to npm
on:
  push:
    tags: ["v*"]
  workflow_dispatch:
    inputs:
      tag:
        description: Existing release tag to retry (for example v1.2.3)
        required: true
        type: string
permissions:
  contents: write
  id-token: write
  pull-requests: read
jobs:
  publish:
    uses: tomgrin10/paseo-plugin-kit/.github/workflows/publish-npm.yml@v0.2.0
    with:
      tag: ${{ inputs.tag || github.ref_name }}
```

Optional `with:` input: `paseo-cli: 0.14.0` installs that `@getpaseo/cli` globally before `npm run verify`, for checks that drive a Paseo daemon.

Pin both to the same tag. A plugin picks up kit changes only when it bumps them. Kit releases never force plugin releases.

## Shared runtime modules (vendored)

A module lives here once two or more plugins use it. Paseo installs plugins with `--ignore-scripts --omit=dev`, so a
plugin can't import the kit at runtime: it keeps a copy, and its CI checks the copy against the kit it pins.

```sh
npx paseo-kit vendor report-issue server/report-issue          # after bumping the kit in devDependencies
npx paseo-kit vendor --check report-issue server/report-issue  # in `npm run verify`
```

Every vendored file starts with `// Vendored from paseo-plugin-kit vX.Y.Z (...). Do not edit; ...`. Change the module
here, release the kit, bump the pin, and vendor again. The files import only each other (with `.ts` extensions), `node:`
and `zod`, and use no TypeScript-only runtime syntax, so they run under `node --experimental-strip-types` as well as in
Paseo's plugin compiler. `zod` comes from wherever the plugin already gets it.

### `report-issue`

Lets an agent file a bug, feature request or feedback about a plugin in the plugin's GitHub repository, carefully: the
first call returns the procedure, the second is a dry run (the exact issue, likely duplicates, what was redacted), and
only a third call with the dry run's `planId` and the person's yes files it. Everything is redacted first (tokens,
emails, IPs, the hostname, home paths, private repository names and PR titles); screenshots upload only with consent.

```ts
import { Reporter, LogRing, environment, manualIssueLink, reportToolDescription } from "./report-issue/index.ts";
const reporter = new Reporter({ name: "My Plugin", repo: "example/app", toolName: "my_report_issue", assetsFolder: "my-plugin",
  github: { request: (method, path, body) => /* one REST call as the person, e.g. through gh api */ },
  diagnostics: async () => ({ sections: [/* versions, environment(), state */], logs: ring.recent(20) }),
  redaction: async () => ({ privateRepos: [/* owner/name the plugin knows */] }) });
await reporter.run(callerAgentId, toolInput); // the caller comes from the host, never from the arguments
```

`redaction` throws when it can't read the names: the report then stops with why, and there is no plan, issue or link.
Never answer an empty list instead. Leave the hook out when the plugin has no names to hide.
When it reads workspace or agent names from Paseo, use a client of the plugin's own that declares the capability
`projectless_workspaces`, and read every page: `context.paseo` leaves out "No project" workspaces and their agents
(Paseo 0.22+), and `list()` gives at most 200 at a time.

Optional: `subject: { param: "workspace_id", read: id => … }` lets a report be about one of the plugin's things. The
agent passes the id, gets `local` (the plugin's view, never filed) to diagnose with, and the issue gets only `section`
(structural rows: states, counts, codes). The same report files once: a confirm whose answer was lost finds the issue
it filed (the REST list of the reporter's own recent issues, and a hidden marker in the body) instead of saying
nothing was filed.

Optional: `local: { target, deliver }` sends reports somewhere on this machine instead of GitHub (a developer's own
workspace, say). `target()` names the destination and is read on every call (null: GitHub as usual). With one set,
the agent still interviews and inspects, but there is no redaction, dry run, confirm or screenshot consent: the fields
call hands `deliver` the full record (fields, unredacted diagnostics, the subject's `local` part, screenshot paths and
a `fingerprint` that is the same for the same kind and title, so a repeat can add an occurrence). The plugin delivers
and says where. `destination: "github"` on the call still files on GitHub. In a report session the outcome is
`delivered`; pass `{ local: true }` to `reportPrompt` so the agent isn't told to wait for a yes.

**Report sessions** (`session.ts`): the sheet's Send opens a workspace of its own for each report, in the project the
sheet was opened from, with one agent that asks the developer through the plugin's question tool and files only after
their yes. The workspace is archived once its agent's turn ends after the report is filed, cancelled or failed; the
outcome is kept in `<dataDir>/reports.json` for the sheet's toast.

```ts
import { ReportSessions, reportPrompt } from "./report-issue/session.ts";
import { reportWorkspaceTitle } from "../shared/report-issue-sheet/index.ts";
const names = { name: "My Plugin", toolName: "my_report_issue", askTool: "my_ask_question", subject: { param: "workspace_id", noun: "workspace" } };
const sessions = new ReportSessions({ name: names.name, dataDir, askTool: names.askTool, title: reportWorkspaceTitle,
  prompt: (kind, text, error, subjectId) => reportPrompt(names, kind, text, error, subjectId, { session: true }),
  project: async workspaceId => /* { projectId, path } of its project, or null */, multiplicity, provider, track, paseo });
const reporter = new Reporter({ /* … */, session: { of: c => sessions.sessionOf(c), end: (c, o) => sessions.end(c, o) } });
// sessions.start(input) on Send; turnEnded(agentId) on each turn end; questionsChanged(...) when questions change; sweep() at start.
```

**`report-issue-sheet`**: the sheet's words (`reportWorkspaceTitle`, `reportSubject`, `placeLine`, `ABOUT_LINE`), a
module of its own with no imports, so it lives beside the plugin's client code and the client never imports server
code. Vendor it with `paseo-kit vendor report-issue-sheet shared/report-issue-sheet`, and pass its
`reportWorkspaceTitle` to `ReportSessions` as `title`.

Each plugin keeps its own adapter (repo, diagnostics, redaction context, subject), its agent tool registration and its
UI (the Report an issue sheet), since those depend on the plugin's own client kit and RPCs. Follow-up, where it
started, and Smart Session vendor it.

### Settings feeds

Vendor `settings-feed-client` under `client/settings-feed` and `settings-feed-server` under
`server/settings-feed`. The shared contract lives in the plugin's `shared/` directory:
`{ name: "example.display-feed", input: z.object({}), event: z.object({ status: z.string(), values: z.unknown().optional() }) }`.
Register it with `registerSettingsFeed(server, contract, server.registerSettings(displayPreferences))` and release
the returned cleanup on unload. The server pushes the initial document and each host settings notification.

Call `watchSettings({ client, contract, read: () => client.rpc(displayRpc.read, {}), apply, revision })` from the
client contribution, then stop it on unload. `apply` validates the document with the plugin's settings schema;
`revision` returns the local change counter so an older read cannot overwrite a setting just saved on this client.
Healthy feeds make no polling RPCs. Older clients and unavailable feeds read immediately and once a minute;
subscription retries back off, and polling stops after a recovered feed stays open for 30 seconds.

### `daemon-endpoint`

A plugin's own connection to the daemon, for every way Paseo can listen: host:port, a bare port, IPv6, a comma list
(the first entry is the main listener), a socket path (`/…`, `~/…`, `unix://…`) and a Windows pipe, with Paseo's own
`parseListenString` rules. Plain JavaScript with its types in `index.d.mts`, so a standalone bridge script can inline it
too. Vendor it with `paseo-kit vendor daemon-endpoint <dir>`.

```ts
import { resolveEndpoint, findWebSocket, daemonAccess, describeConnectFailure, failureLog, daemonHttpGet } from "./daemon-endpoint/index.mjs";
const endpoint = resolveEndpoint(config.daemon?.listen, process.env, homedir()); // PASEO_DAEMON_URL wins
const ws = findWebSocket(); // the `ws` package beside Paseo's client, or null
const client = new DaemonClient({ ...daemonAccess(ws, { home: paseoHome, endpoint }), /* … */ }); // again for every connect
const failures = failureLog(line => console.error(`[my-plugin] ${line}`));
try { await client.connect(); failures.opened(); } catch (error) { failures.failed(describeConnectFailure(endpoint, error)); }
const status = await daemonHttpGet(endpoint, "/api/status", 2000); // the same endpoint, socket included
```

Why each part: Node's built-in WebSocket (DaemonClient's default) refuses `ws+unix://` and reports an empty error, so
`webSocketFactory` opens the `ws` package Paseo's client ships with. Inside a plugin process the plugin's own
`require.resolve` doesn't find the host's client, so `findWebSocket` resolves it from Paseo's plugin runner
(`process.argv[1]`); pass more bases when the code runs elsewhere. `failureLog` keeps a reconnect loop to one line per
cause. Follow-up and Send to Paseo use it.

`daemonAccess` gets the plugin in, also on a Paseo with a password, in Paseo's own order: the owner socket that Paseo
0.22+ names in its lock (no password there), else `PASEO_PASSWORD` or `PASEO_PASSWORD_FILE`, else the home's
`local-credential` from before 0.22. The socket and the credential count only while the lock of that home names the
address being dialled and its process runs, so neither reaches another program. Throws when `PASEO_PASSWORD_FILE` is
needed and can't be read.

### `call-plugin`: talking to another plugin

One plugin's server can call another's RPC through the daemon client (`invokePluginRpc`). The other plugin may be
missing, older than the method, slow, or the socket may drop mid-call, so a call comes back as one of three outcomes.
Vendor it with `paseo-kit vendor call-plugin server/call-plugin`.

```ts
import { pluginCaller, PluginUnreachableError } from "./call-plugin/index.ts";
const callPlugin = pluginCaller(
  (plugin, method, input) => client ? client.invokePluginRpc(plugin, method, input) : Promise.reject(new PluginUnreachableError("not connected")),
  { isConnected: () => client?.getConnectionState?.().status === "connected" },
);
const result = await callPlugin("other-plugin", "other.method", { key: "a" }, { timeoutMs: 2000 });
if (result.status === "ok") useReply(parse(result.value));       // another plugin's shape: validate it
else if (result.status === "absent") behaveAsToday();            // reason: "not-installed" | "no-method" (too old)
else keepOwnSurface();                                           // unknown: "timeout" | "unreachable" | "error"
```

- **"Couldn't ask" is never "has nothing".** `unknown` means the question didn't get an answer. Keep your own behavior
  and never show "none" for it.
- **After `timeout` or `unreachable` the call may have happened.** The plugin can have done the work before it stopped,
  or finish it after the wait ended. Before you repeat a call that changes something, make sure a second one does no
  harm. A plugin that stopped or whose process ended mid-call, and a closed connection, are `unreachable`.
- **`absent` needs Paseo's own whole sentence about the plugin and method you called.** Anything else is `unknown`.
  `error` is the called plugin's own refusal or failure, whatever words it uses.
- **Every plugin works without the other.** `absent` and `unknown` both fall back to what the plugin does alone.
- `absent` is remembered for 30 s (per plugin, or per method when it's too old), so a frequent caller doesn't keep
  probing; `unknown` is never remembered. The kit holds no connection: pass the client you already keep.
- Publish RPCs with shapes and never name a caller.

**Handing items to Follow-up's Needs you** (`call-plugin/attention.ts`, vendored with the module). For the few things a
person must act on, a plugin keeps an `AttentionReporter` and gives it its current set; it sends
`follow.attention-set` only when the set changes and resends at half the TTL while an item is open (no polling).

```ts
import { AttentionReporter } from "./call-plugin/attention.ts";
const attention = new AttentionReporter({ source: "my-plugin", call: callPlugin, ttlMs: 120_000, onTaken: redraw });
void attention.update([{ key: "disk", title: "Disk at 97%", severity: "critical" }]); // [] clears
if (!attention.taken().has("disk")) showOwnWarning();  // only an ok answer takes an item
attention.hold();   // stopped knowing (e.g. stopped sampling): no resends, the rows expire on their own
attention.stop();   // on unload
```

### `popover-canvas`: popovers on Paseo 0.20

Paseo 0.20 hands plugin popovers a raw bounded canvas: no host ScrollView, no outer padding, a wide popover capped at
440px, a compact sheet at 80% of the screen. Older Paseo still pads (12px) and scrolls the body. `popoverCanvas` gives
the body what the old host gave it on 0.20+ and passes it through on older hosts, so nothing doubles. Vendor it with
`paseo-kit vendor popover-canvas client/popover-canvas`.

```tsx
import { createElement, Fragment } from "react";
import { View } from "react-native";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { hostPopoversAreRawCanvas, popoverCanvas } from "./popover-canvas/index.ts";

const Canvas = popoverCanvas({ createElement, Fragment, View, ScrollView }, hostPopoversAreRawCanvas(client));
const Content = () => <Canvas footer={<Button />}>{rows}</Canvas>;  // footer pinned on 0.20, scrolls along before
```

The signal is the client capabilities that shipped with the raw canvas (`addComposerPillItem`, `addAction`): the
plugin SDK exposes no app version.

### `settings-group`: the heading over a group of settings

Since Paseo 0.23, a person with more than one host sees each host's plugin settings inside a card. Paseo's own
`SettingsSection` loses its distances in there and loose rows lose their edge, and a plugin can't tell where it is drawn.
Two parts look right in both places: this heading (name, optional tip, content 8 px under the name, nothing outside), and
Paseo's `SettingsCard` around the rows. Vendor it with `paseo-kit vendor settings-group client/settings-group`.

```tsx
import { createElement, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, SettingsCard, SettingsRow } from "@getpaseo/plugin/client/ui";
import { SETTINGS_GROUP_GAP, settingsGroup } from "./settings-group/index.ts";

const SettingsGroup = settingsGroup({ createElement, useState, View, Text, Pressable, Icon });  // once, at module level
const Screen = ({ theme, layout }) => <View style={{ gap: SETTINGS_GROUP_GAP, paddingBottom: SETTINGS_GROUP_GAP }}>
  <SettingsGroup title="Engine" theme={theme} compact={layout.compact} tip={{ text: "What runs.", label: "About Engine" }}>
    <SettingsCard><SettingsRow label="Model" /><SettingsRow label="Language" /></SettingsCard>
  </SettingsGroup>
</View>;
```

- `SettingsCard` draws a line between its direct children. Give it the rows themselves (an array is fine), not a
  component that draws several rows or none.
- Anything in the card that isn't a Paseo row needs the rows' 16 px inset from the plugin.
- `tip.label` names the tip's button for screen readers; the plugin passes it, so it can be translated.

Dictation uses it.

### `secret-core`: secrets for agents through files

Passing a secret (an API key, a password, a certificate) to an agent without the value entering its conversation: the
plugin writes the value to a 0600 file and the agent gets only the path. Vendor it with
`paseo-kit vendor secret-core server/secret-core`. It imports only `node:` modules.

```ts
import { attachText, createSecretStore, SecretGuard, validateName, validateValue } from "./secret-core/index.ts";

const store = createSecretStore({ root: join(paseoHome, "secrets") });  // one root per host, shared by every plugin
const ref = await store.write({ name: "STRIPE_SECRET_KEY", value, owner: { workspaceId }, ttlMs, source: "agent-request" });
message(attachText(ref));                                    // name, path and how to use it; never the value
const guard = new SecretGuard({ pluginId: "my-plugin", store, paseoHome });
await guard.start();                                         // lease: one plugin per root serves the hook and the rules
appendSystemPrompt(guard.rules());                           // null when another plugin on this root holds the lease
await guard.sync();                                          // after a write or removal: the hook is in only while a secret lives
```

- **The store**: atomic writes (temp file, fsync, rename), never follows a symlink, 64 KiB cap, paths stay inside the
  root, `list` returns names and paths only, `sweep`/`removeOwnedBy` for expiry and archive.
- **The guard** (`checkToolCall`, served by `SecretGuard` over a unix socket to a Claude Code PreToolUse hook): blocks a
  read tool or a shell read of a secret file and says how to use it instead. It stops accidental reads, not a
  determined agent: anything with a shell can still read a file it can name.
- **The backstop**: `findLeaks(text, store)` finds a value in a transcript by keyed fingerprints, for agents the hook
  doesn't reach (Codex).

### `layout-swap`: search that forgives the keyboard layout

A query typed with the wrong keyboard layout active still finds what was meant: `דצשרא` finds "Smart Session". Plain
JavaScript with its types in `index.d.mts`, so a standalone script can inline it too. Vendor it with
`paseo-kit vendor layout-swap shared/layout-swap`.

```ts
import { withLayouts, filterWithLayouts, layoutHint, layoutQueries, LayoutCapture } from "./layout-swap/index.mjs";
const hits = withLayouts(query, q => search(q), { keyOf: hit => hit.id, physical }); // typed matches first, then converted
const hint = layoutHint(hits);              // "Showing results for …" only when a converted query finds more
const kept = filterWithLayouts(items, (item, q) => item.title.includes(q), query, physical); // a filtered list, its own order
const capture = new LayoutCapture();        // web: on keydown capture.key(e, value, selectionStart, selectionEnd),
const rebuilt = capture.change(value);      // then on change: the query as typed on US QWERTY, or null
```

A converted query comes from the physical keys typed (`LayoutCapture`, any layout on the web; paste, cut, drop, IME
composition and selection edits drop it until the field is empty), else from tables for the Hebrew SI-1452 and Russian
ЙЦУКЕН key positions (phones, paste). `layoutQueries(query, physical)` gives the raw variants. Follow-up and Switcher use
it.

### `workspace-search`: one ranking for every search over workspaces

Follow-up's word matcher and ranking, so the same words find the same workspaces in the same order wherever they're
typed. The plugin builds the documents (name, branch, PR, linked item, agent, project, ask); the module only matches and
orders. Plain JavaScript with its types beside it. Vendor it with `paseo-kit vendor workspace-search shared/workspace-search`.

```ts
import { indexDocs, search, excerpt } from "./workspace-search/index.mjs";
const index = indexDocs([{ key: "w1", title: "Webhook retries", group: "live", at: null, fields: [{ field: "name", text: "Webhook retries" }, { field: "pr", text: "#7002 Retry failed webhooks" }] }]);
search(index, "#7002", { withLayouts }); // best first; `via` says where it matched when the title doesn't show it
```

`withLayouts` (from `layout-swap`) is optional. Send to Paseo uses it; the rules came from Follow-up's `shared/search.ts`.

### `slack-setup`: the pure parts of setting up a Slack app

Slack's create link with the manifest filled in (`createAppUrl`), the app's name with its owner's in brackets, in the
characters and the length Slack takes (`ownedName`, `slackName`, `SLACK_LIMITS`), the line that says so when that isn't
what was typed (`nameNote`), what to ask before an app is made without a name (`noNameAsk`), what was pasted
(`readToken`), the app's own pages (`appPages`) and Slack's error codes in plain words (`explainSlackError`). Nothing
here calls Slack, and no text it returns ever holds a token or a code it doesn't know. Each plugin keeps its manifest,
screen, storage and Slack calls. Plain JavaScript with its types beside it.
Vendor it with `paseo-kit vendor slack-setup shared/slack-setup`.

```ts
import { SLACK_LIMITS, appPages, createAppUrl, explainSlackError, ownedName, readToken } from "./slack-setup/index.mjs";
const link = createAppUrl(manifest(ownedName("My Plugin", "alice", SLACK_LIMITS.appName))); // "My Plugin (alice)"
const { kind, token, appId } = readToken(pasted); // "app" | "bot" | "user" | "config" | "unknown"
appPages(appId).install; // the page with the bot token
explainSlackError("missing_scope", "app"); // { problem, fix }
```

## Releasing the kit

1. Bump `version` in package.json, fold `changes/` into `release-notes/<version>.md` (New / Improved / Fixed), and merge to main.
2. Tag `vX.Y.Z` on main and push the tag.

The kit isn't published to npm; plugins install it from the git tag.
