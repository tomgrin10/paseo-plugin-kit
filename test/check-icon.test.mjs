import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkIcon, pngSize } from "../release/check-icon.mjs";

const bin = new URL("../bin/paseo-kit.mjs", import.meta.url).pathname;

function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function plugin({ icon = "assets/icon.png", files = ["paseo-plugin.json", "assets/"], image = png(256, 256) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "kit-icon-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "example-plugin", version: "1.0.0", files }));
  writeFileSync(join(dir, "paseo-plugin.json"), JSON.stringify(icon === null ? { name: "Example" } : { name: "Example", icon }));
  if (image) {
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "assets/icon.png"), image);
  }
  return dir;
}

test("reads a PNG's size and rejects anything else", () => {
  assert.deepEqual(pngSize(png(256, 256)), { width: 256, height: 256 });
  assert.equal(pngSize(Buffer.from("<svg/>")), null);
});

test("passes when the package ships the manifest icon as a 256x256 PNG", () => {
  const dir = plugin();
  try {
    assert.equal(checkIcon(dir, ["package.json", "paseo-plugin.json", "assets/icon.png"]), "assets/icon.png");
    assert.equal(checkIcon(dir, ["paseo-plugin.json", "assets/icon.png"]), "assets/icon.png");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails each way a release could leave the registry without the right icon", () => {
  const cases = [
    [plugin({ icon: null }), ["paseo-plugin.json"], /no "icon"/],
    [plugin({ icon: "https://example.com/icon.png" }), ["paseo-plugin.json"], /not a URL/],
    [plugin(), ["paseo-plugin.json"], /doesn't ship its icon assets\/icon\.png/],
    [plugin({ image: Buffer.from("<svg/>") }), ["paseo-plugin.json", "assets/icon.png"], /not a PNG/],
    [plugin({ image: png(512, 512) }), ["paseo-plugin.json", "assets/icon.png"], /512x512/],
  ];
  for (const [dir, files, error] of cases) {
    try {
      assert.throws(() => checkIcon(dir, files), error);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("a manifest icon elsewhere must be the same image as assets/icon.png", () => {
  const dir = plugin();
  try {
    mkdirSync(join(dir, "media"));
    writeFileSync(join(dir, "media/tile.png"), png(256, 256));
    writeFileSync(join(dir, "paseo-plugin.json"), JSON.stringify({ name: "Example", icon: "media/tile.png" }));
    const files = ["paseo-plugin.json", "assets/icon.png", "media/tile.png"];
    assert.equal(checkIcon(dir, files), "media/tile.png");
    const other = png(256, 256);
    other[32] = 1;
    writeFileSync(join(dir, "media/tile.png"), other);
    assert.throws(() => checkIcon(dir, files), /differs from assets\/icon\.png/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the CLI reads npm's real pack list: an icon left out of files fails the release", () => {
  const good = plugin();
  const bad = plugin({ files: ["paseo-plugin.json"] });
  try {
    assert.match(execFileSync("node", [bin, "check-icon", "--plugin-dir", good], { encoding: "utf8" }), /Icon ships: assets\/icon\.png/);
    const run = spawnSync("node", [bin, "check-icon", "--plugin-dir", bad], { encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /doesn't ship its icon/);
  } finally {
    rmSync(good, { recursive: true, force: true });
    rmSync(bad, { recursive: true, force: true });
  }
});

test("the publish workflow runs the icon check before anything is published", () => {
  const workflow = readFileSync(new URL("../.github/workflows/publish-npm.yml", import.meta.url), "utf8");
  const check = workflow.indexOf('paseo-kit.mjs" check-icon');
  assert.ok(check > 0, "publish-npm.yml runs paseo-kit check-icon");
  assert.ok(check < workflow.indexOf('"publish", "--access"'), "before npm publish");
});
