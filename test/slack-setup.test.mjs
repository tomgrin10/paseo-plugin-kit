import test from "node:test";
import assert from "node:assert/strict";
import { appPages, cleanName, createAppUrl, explainSlackError, nameNote, noNameAsk, ownedName, readToken, SLACK_LIMITS, slackName } from "../slack-setup/index.mjs";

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

/** What Slack is known to take: its own username letters, the space, and the brackets around the name. */
const TAKES = /^[A-Za-z0-9 ._()-]+$/;

test("ownedName: the name in brackets, and no name means just the product", () => {
  assert.equal(ownedName("Acme", " alice \n smith ", 80), "Acme (alice smith)");
  for (const none of [null, undefined, "", " \n\t "]) assert.equal(ownedName("Acme", none, 35), "Acme");
  assert.equal(ownedName("Acme", "al\ud83dice", 35), "Acme (alice)", "a broken half is dropped");
  assert.equal(ownedName("Acme", "ali\u202ece", 35), "Acme (alice)");
});

test("ownedName: only what Slack takes is left of a name (it refused 'Paseo \u00b7 name' on 2026-12-28)", () => {
  for (const [typed, left] of [
    ["al\u00b7ice", "al ice"], ["\u00b7", ""], ["alice \ud83e\udd8a", "alice"], ["\ud83e\udd8a", ""], ["\u05e0\u05d5\u05e2\u05d4", ""], ["\u05e0\u05d5\u05e2\u05d4 Noa", "Noa"], ["\uace0\ub3c4\ub9ac", ""],
    ["\u017dofie", "Zofie"], ["Jos\u00e9", "Jose"], ["S\u00f8ren \u0141uk", "Soren Luk"], ["Stra\u00dfe", "Strasse"], ["O'Neil", "ONeil"], ["O\u2019Neil", "ONeil"], ["Dana (she)", "Dana she"], ["Al/Bo", "Al Bo"],
    ["J. R. R", "J. R. R"], ["mary-jane_2", "mary-jane_2"], ["...", ""], ["()", ""],
  ]) {
    assert.equal(slackName(typed), left, typed);
    assert.equal(ownedName("Acme", typed, 35), left ? `Acme (${left})` : "Acme", typed);
  }
  for (const product of ["Acme", "Acme Notes"]) for (const name of ODD) for (const limit of Object.values(SLACK_LIMITS)) assert.match(ownedName(product, name, limit), TAKES);
});

test("ownedName: cut inside the name, so the bracket always closes", () => {
  for (const product of ["Acme", "Acme for everyone"]) for (const name of ["a".repeat(90), "ab ".repeat(40), "Wilhelmina Alexandra"]) for (let limit = product.length; limit <= 80; limit++) {
    const out = ownedName(product, name, limit);
    assert.ok(out.length <= limit, `${out} at ${limit}`);
    if (out !== product) assert.match(out, /^[A-Za-z ]+ \(\S(.*\S)?\)$/, out);
  }
  assert.equal(ownedName("Acme", "a".repeat(90), 24), `Acme (${"a".repeat(17)})`, "all the room is used");
});

test("nameNote: says what the app will be called when that isn't what was typed", () => {
  for (const same of ["alice", " alice  smith ", "", null]) assert.equal(nameNote("Acme", same), null);
  assert.equal(nameNote("Acme", "Jos\u00e9"), "In Slack it will be called Acme (Jose).");
  assert.match(nameNote("Acme", "a".repeat(90)), /^In Slack it will be called Acme \(a+\)\.$/);
  assert.equal(nameNote("Acme", "\u05e0\u05d5\u05e2\u05d4"), "Slack only takes names in English letters, so the app would be called just Acme.");
});

test("noNameAsk: names the product and gives both ways on", () => {
  const ask = noNameAsk("Acme");
  assert.match(ask.why, /called just "Acme" look the same/);
  for (const words of Object.values(ask)) assert.ok(words);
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
