import test from "node:test";
import assert from "node:assert/strict";
import { checkDistTags, chooseDistTag, expectedDistTag, waitForDistTags } from "../release/check-dist-tag.mjs";

const reply = (status, body = {}) => ({ ok: status === 200, status, json: async () => body });
const npmHas = (latest, ...versions) => reply(200, { "dist-tags": { latest }, versions: Object.fromEntries(versions.map(v => [v, {}])) });

test("a stable version goes to latest; a prerelease too, until npm has a stable one", () => {
  assert.equal(expectedDistTag("1.2.3"), "latest");
  assert.equal(expectedDistTag("1.2.3", { tags: { latest: "1.2.2" }, versions: ["1.2.2"] }), "latest");
  for (const v of ["1.0.0-beta.0", "2.0.0-rc.1", "0.4.0-alpha"]) {
    assert.equal(expectedDistTag(v), "latest", `${v}: a new package`);
    assert.equal(expectedDistTag(v, { tags: { latest: "0.1.0-beta.2", beta: "0.1.0-beta.9" }, versions: ["0.0.0-stage", "0.1.0-beta.2", "0.1.0-beta.9"] }), "latest", `${v}: only betas so far`);
    assert.equal(expectedDistTag(v, { tags: { latest: "0.3.0" }, versions: ["0.3.0-beta.1", "0.3.0"] }), "beta", `${v}: after a stable`);
    assert.equal(expectedDistTag(v, { tags: { latest: "0.4.0-beta.1" }, versions: ["0.3.0", "0.4.0-beta.1"] }), "beta", `${v}: latest was moved to a beta by hand, the stable is still there`);
  }
});

test("the dist-tag is chosen from what npm has, and only npm's own not found means a new package", async () => {
  const waits = [], choose = (version, ...answers) => { let n = 0; return chooseDistTag("@example/app", version, { sleep: async ms => { waits.push(ms); }, fetchRegistry: async url => { assert.equal(url, "https://registry.npmjs.org/%40example%2Fapp"); const a = answers[Math.min(n++, answers.length - 1)]; if (a instanceof Error) throw a; return a; } }); };
  assert.equal(await choose("0.1.0-beta.1", reply(404)), "latest");
  assert.equal(await choose("0.1.0-beta.3", npmHas("0.1.0-beta.0", "0.1.0-beta.0", "0.1.0-beta.2")), "latest");
  assert.equal(await choose("1.1.0-beta.0", npmHas("1.0.0", "1.0.0")), "beta");
  assert.deepEqual(waits, []);
  assert.equal(await choose("1.1.0-beta.0", new Error("network unavailable"), reply(503), reply(200, {}), npmHas("1.0.0", "1.0.0")), "beta");
  await assert.rejects(choose("1.1.0-beta.0", reply(503)), /Can't choose.*503/, "never a guess: a guess could put a beta on latest");
  await assert.rejects(choose("1.1.0-beta.0", reply(200, {})), /without versions/);
  assert.equal(await choose("1.1.0", new Error("not asked")), "latest");
});

test("a prerelease on latest is an error as soon as there is a stable version, even when beta also points at it", () => {
  const stable = ["1.0.0", "1.1.0-beta.0"];
  assert.throws(() => checkDistTags("1.1.0-beta.0", { latest: "1.1.0-beta.0", beta: "1.1.0-beta.0" }, stable), /tagged latest/);
  assert.throws(() => checkDistTags("1.1.0-beta.0", { latest: "1.0.0", beta: "1.0.9-beta.3" }), /beta dist-tag is 1\.0\.9-beta\.3/);
  assert.throws(() => checkDistTags("1.1.0", { latest: "1.0.0" }), /latest dist-tag is 1\.0\.0/);
  assert.equal(checkDistTags("1.1.0-beta.0", { latest: "1.0.0", beta: "1.1.0-beta.0" }, stable), "beta");
  assert.equal(checkDistTags("1.1.0", { latest: "1.1.0", beta: "1.1.0-beta.0" }), "latest");
  assert.equal(checkDistTags("0.1.0-beta.1", { latest: "0.1.0-beta.1" }, ["0.1.0-beta.1"]), "latest");
  assert.throws(() => checkDistTags("0.1.0-beta.2", { latest: "0.1.0-beta.1", beta: "0.1.0-beta.2" }, ["0.1.0-beta.1", "0.1.0-beta.2"]), /latest dist-tag is 0\.1\.0-beta\.1/);
});

test("the publish workflow runs the release tools of its own commit, and a dry run publishes nothing", async () => {
  const { readFileSync } = await import("node:fs");
  const workflow = readFileSync(new URL("../.github/workflows/publish-npm.yml", import.meta.url), "utf8");
  assert.doesNotMatch(workflow, /node_modules\/(\.bin\/paseo-kit|paseo-plugin-kit)/);
  assert.match(workflow, /"publish".*\.\.\.\(dry \? \["--dry-run"\] : \[\]\)/);
  assert.match(workflow, /\n  release:\n    name: [^\n]*\n    needs: publish\n    if: \$\{\{ !inputs\.dry-run \}\}/);
  assert.equal(workflow.match(/test "\$\(git -C "\$RUNNER_TEMP\/paseo-kit" rev-parse HEAD\)" = "\$KIT_SHA"/g).length, 2);
});

test("publication verification waits through npm processing using uncached registry reads", async () => {
  const { readFileSync } = await import("node:fs");
  const checker = readFileSync(new URL("../release/check-dist-tag.mjs", import.meta.url), "utf8");
  const workflow = readFileSync(new URL("../.github/workflows/publish-npm.yml", import.meta.url), "utf8");
  assert.match(checker, /15 \* 60 \* 1000/);
  assert.match(checker, /"Cache-Control": "no-cache"/);
  assert.match(checker, /Pragma: "no-cache"/);
  assert.doesNotMatch(workflow, /attempt < 60/);
});

function registryClock(reply) {
  let elapsed = 0;
  const delays = [];
  const requests = [];
  return {
    elapsed: () => elapsed, delays, requests,
    options: {
      now: () => elapsed,
      sleep: async ms => { delays.push(ms); elapsed += ms; },
      fetchRegistry: async (url, options) => {
        requests.push({ url, options });
        return reply(elapsed, requests.length);
      },
    },
  };
}
const version = "1.3.0-beta.0";
const integrity = "sha512-example";
const metadata = (tags = { beta: version, latest: "1.2.1" }, contents = integrity) => ({
  ok: true,
  json: async () => ({ "dist-tags": tags, versions: { "1.2.1": {}, [version]: { dist: { integrity: contents } } } }),
});

test("registry waits beyond five minutes for processing, then requires both integrity and tags", async () => {
  const clock = registryClock(elapsed => elapsed < 6 * 60 * 1000
    ? { ok: false, status: 404 }
    : metadata({ beta: elapsed < 14 * 60 * 1000 ? "1.2.0-beta.0" : version, latest: "1.2.1" }));
  assert.equal(await waitForDistTags("@example/app", version, { integrity, ...clock.options }), "beta");
  assert.ok(clock.elapsed() >= 14 * 60 * 1000 && clock.elapsed() < 15 * 60 * 1000);
  assert.deepEqual(clock.delays.slice(0, 4), [5000, 10000, 20000, 30000]);
  assert.ok(Math.max(...clock.delays) <= 30000);
  for (const { url, options } of clock.requests) {
    assert.equal(url, "https://registry.npmjs.org/%40example%2Fapp");
    assert.equal(options.headers["Cache-Control"], "no-cache");
    assert.equal(options.headers.Pragma, "no-cache");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
  }
});

test("registry fails after fifteen minutes when the expected tag stays wrong", async () => {
  const clock = registryClock(() => metadata({ beta: "1.2.0-beta.0", latest: "1.2.1" }));
  await assert.rejects(waitForDistTags("acme", version, { integrity, ...clock.options }), /timed out.*beta dist-tag/);
  assert.equal(clock.elapsed(), 15 * 60 * 1000);
});

test("registry rejects prerelease latest immediately, even before contents are available", async () => {
  const clock = registryClock(() => metadata({ beta: version, latest: version }, null));
  await assert.rejects(waitForDistTags("acme", version, { integrity, ...clock.options }), /tagged latest/);
  assert.equal(clock.requests.length, 1);
  assert.deepEqual(clock.delays, []);
});

test("registry rejects immutable content mismatches instead of accepting correct tags", async () => {
  const clock = registryClock(() => metadata(undefined, "sha512-other"));
  await assert.rejects(waitForDistTags("acme", version, { integrity, ...clock.options }), /different contents/);
  assert.equal(clock.requests.length, 1);
  assert.deepEqual(clock.delays, []);
});

test("registry retries transient network, malformed JSON and missing integrity, with a bounded deadline", async () => {
  const clock = registryClock((elapsed, attempt) => {
    if (attempt === 1) throw new Error("network unavailable");
    if (attempt === 2) return { ok: true, json: async () => { throw new SyntaxError("incomplete JSON"); } };
    if (attempt === 3) return { ok: true, json: async () => ({ "dist-tags": { beta: version } }) };
    return metadata();
  });
  assert.equal(await waitForDistTags("acme", version, { integrity, ...clock.options }), "beta");
  assert.equal(clock.requests.length, 4);
  const absent = registryClock(() => ({ ok: false, status: 503 }));
  await assert.rejects(waitForDistTags("acme", version, { ...absent.options, timeoutMs: 12000 }), /timed out.*503/);
  assert.equal(absent.elapsed(), 12000);
  assert.deepEqual(absent.delays, [5000, 7000]);
});

test("tag-only callers still verify without an integrity argument", async () => {
  const clock = registryClock(() => metadata());
  assert.equal(await waitForDistTags("acme", version, clock.options), "beta");
  assert.equal(clock.requests.length, 1);
});

test("the first beta of a package is verified on latest", async () => {
  const clock = registryClock(elapsed => elapsed ? { ok: true, json: async () => ({ "dist-tags": { latest: version }, versions: { [version]: { dist: { integrity } } } }) } : { ok: false, status: 404 });
  assert.equal(await waitForDistTags("acme", version, { integrity, ...clock.options }), "latest");
});
