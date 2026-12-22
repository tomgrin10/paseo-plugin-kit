import test from "node:test";
import assert from "node:assert/strict";
import { appPages, characters, cleanName, createAppUrl, explainSlackError, ownedName, readToken, SLACK_LIMITS } from "../slack-setup/index.mjs";

const ODD = ["alice", "", `"Al" & O'Neil #1 + <b> 50% (x) \\ /?=`, "נועה", "山田 Žofie", "🦊👩‍👩‍👧‍👦", "a ".repeat(200)];

test("createAppUrl: the manifest parses back exactly, whatever is in it", () => {
  for (const name of ODD) {
    const manifest = { display_information: { name }, list: [name, { [name]: 1 }] };
    const link = createAppUrl(manifest), url = new URL(link);
    assert.equal(url.origin + url.pathname, "https://api.slack.com/apps");
    assert.deepEqual([...url.searchParams.keys()], ["new_app", "manifest_json"]);
    assert.equal(url.hash, "");
    assert.deepEqual(JSON.parse(url.searchParams.get("manifest_json")), manifest);
    assert.doesNotMatch(link, /[\s"'()<>#+]/, "safe inside Markdown");
  }
});

test("ownedName: tidied, within the limit, and no name means just the product", () => {
  assert.equal(ownedName("Acme", " alice \n smith ", 80), "Acme · alice smith");
  for (const none of [null, undefined, "", " \n\t "]) assert.equal(ownedName("Acme", none, 35), "Acme");
  assert.equal(ownedName("Acme", "al\ud83dice", 35), "Acme · alice", "a broken half is dropped, so the link can be built");
  assert.equal(ownedName("Acme", "ali\u202ece", 35), "Acme · alice");
  for (const name of ODD) for (const limit of Object.values(SLACK_LIMITS)) assert.ok(ownedName("Acme Notes", name, limit).length <= limit);
});

test("ownedName: an emoji or an accented letter is never cut in half, with and without Intl.Segmenter", () => {
  const whole = ["👩‍👩‍👧‍👦", "👍🏽", "🇫🇷", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "❤️", "é", "x̂̃", "🦊"];
  for (const ch of whole) {
    for (const Segmenter of [Intl.Segmenter, null]) assert.deepEqual(characters(`a${ch}${ch}b`, Segmenter), ["a", ch, ch, "b"], ch);
    for (let limit = 7; limit < 40; limit++) {
      const cut = ownedName("Acme", ch.repeat(12), limit);
      const kept = cut === "Acme" ? "" : cut.slice("Acme · ".length);
      assert.equal(kept, ch.normalize("NFC").repeat(kept.length / ch.normalize("NFC").length), `${ch} at ${limit}`);
    }
  }
  assert.equal(cleanName("e\u0301"), "\u00e9", "composed, so the accent is one character");
});

const APP = `xapp-1-A0ACME0042-1111111111-${"f".repeat(40)}`, BOT = `xoxb-1111111111-2222222222-${"a".repeat(24)}`;

test("readToken: the kind by its prefix, trimmed, and the app id only from an app-level token", () => {
  assert.deepEqual(readToken(`  ${APP}\n`), { kind: "app", token: APP, appId: "A0ACME0042" });
  assert.deepEqual(readToken(`"${BOT}"`), { kind: "bot", token: BOT, appId: null });
  assert.deepEqual(readToken("xapp-1-nope-1-f"), { kind: "app", token: "xapp-1-nope-1-f", appId: null });
  assert.equal(readToken("xoxp-1-2-3-a").kind, "user");
  assert.equal(readToken("xoxe.xoxp-1-abc").kind, "config");
  assert.equal(readToken("xoxe-1-abc").kind, "config");
  for (const other of ["", "hello", `${APP} ${BOT}`, `token: ${BOT}`, "xoxb-", null, undefined]) assert.deepEqual(readToken(other), { kind: "unknown", token: null, appId: null });
});

test("appPages: the app's own pages, or the list of apps for anything that isn't an app id", () => {
  assert.deepEqual(appPages("A0ACME0042"), {
    appLevelTokens: "https://api.slack.com/apps/A0ACME0042/general", oauth: "https://api.slack.com/apps/A0ACME0042/oauth",
    install: "https://api.slack.com/apps/A0ACME0042/install-on-team", appHome: "https://api.slack.com/apps/A0ACME0042/app-home",
  });
  for (const bad of [null, undefined, "", "../x", "A0ACME0042/../../x", "T0ACME0001"]) assert.ok(Object.values(appPages(bad)).every(u => u === "https://api.slack.com/apps"));
});

test("explainSlackError: plain words for both boxes, and never the code it doesn't know or a token", () => {
  const known = ["user_token", "config_token", "not_a_token", "not_allowed_token_type", "invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive", "missing_scope", "no_permission",
    "access_denied", "team_access_not_granted", "ratelimited", "internal_error", "service_unavailable", "network"];
  for (const kind of ["app", "bot"]) {
    for (const code of known) {
      const { problem, fix } = explainSlackError(code, kind);
      assert.match(problem, /^[A-Z].*\.$/); assert.match(fix, /^[A-Z].*\.$/);
      assert.ok(!`${problem} ${fix}`.includes(code) , `${code} is said in words`);
    }
    for (const odd of [APP, BOT, "some_new_code", "__proto__", "", undefined]) {
      const said = explainSlackError(odd, kind);
      assert.equal(said.problem, "Slack refused this token.");
      if (odd) assert.ok(!JSON.stringify(said).includes(odd));
    }
  }
  assert.match(explainSlackError("missing_scope", "app").fix, /connections:write/);
  assert.match(explainSlackError("not_a_token", "app").fix, /xapp-/);
  assert.match(explainSlackError("not_a_token", "bot").fix, /xoxb-/);
});
