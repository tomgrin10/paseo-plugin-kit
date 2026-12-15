// other-plugins: every README gets the same list, minus itself, and the generator only touches its own section.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { applySection, renderSection, loadPlugins, START, END } from "../other-plugins/other-plugins.mjs";

test("plugins.json: alphabetical, unique, complete rows", () => {
  const plugins = loadPlugins();
  const names = plugins.map(p => p.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  assert.equal(new Set(plugins.map(p => p.package)).size, plugins.length);
  for (const p of plugins) {
    for (const key of ["name", "package", "repo", "icon", "line"]) assert.ok(p[key], `${p.name ?? "?"} has ${key}`);
    assert.match(p.repo, /^tomgrin10\//);
    if (p.page) assert.match(p.page, /^https:\/\/paseo\.sh\/plugins\/tomgrin10\/[a-z-]+$/);
    assert.match(p.line, /^[A-Z].*\.$/, `${p.name}: one sentence`);
    assert.doesNotMatch(p.line, /—/, `${p.name}: no em dash`);
  }
});

test("renderSection leaves out the plugin itself and links the plugin page, or the repo when unlisted", () => {
  const plugins = [
    { name: "Alpha", package: "paseo-alpha", repo: "tomgrin10/paseo-alpha", page: "https://paseo.sh/plugins/tomgrin10/alpha", icon: "assets/icon.png", line: "Does a." },
    { name: "Beta", package: "paseo-beta", repo: "tomgrin10/paseo-beta", icon: "assets/icon.png", line: "Does b | c." },
  ];
  const section = renderSection("paseo-alpha", plugins);
  assert.ok(section.startsWith(START) && section.endsWith(END));
  assert.doesNotMatch(section, /Alpha/);
  assert.match(section, /\[Beta\]\(https:\/\/github\.com\/tomgrin10\/paseo-beta\)/);
  assert.match(section, /raw\.githubusercontent\.com\/tomgrin10\/paseo-beta\/main\/assets\/icon\.png/);
  assert.match(section, /Does b \\\| c\./);
  assert.match(renderSection("paseo-beta", plugins), /\[Alpha\]\(https:\/\/paseo\.sh\/plugins\/tomgrin10\/alpha\)/);
});

test("applySection replaces an old hand-written section, keeps what follows, and is idempotent", () => {
  const readme = "# X\n\nIntro.\n\n## Other plugins\n\n- [Old](https://example.com) — old.\n\n## License\n\nMIT\n";
  const once = applySection(readme, "SECTION");
  assert.equal(once, "# X\n\nIntro.\n\nSECTION\n\n## License\n\nMIT\n");
  const section = renderSection("paseo-defer");
  const first = applySection(readme, section);
  assert.equal(applySection(first, section), first);
  assert.ok(first.endsWith("\n\n## License\n\nMIT\n"));
});

test("applySection adds the section before License, or at the end", () => {
  assert.equal(applySection("# X\n\n## License\n\nMIT\n", "S"), "# X\n\nS\n\n## License\n\nMIT\n");
  assert.equal(applySection("# X\n", "S"), "# X\n\nS\n");
});

test("paseo-kit other-plugins writes, then --check passes; a stale README fails --check", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-other-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "paseo-vitals" }));
  writeFileSync(join(dir, "README.md"), "# Vitals\n\n## Other plugins\n\n- old\n\n## License\n\nMIT\n");
  const bin = new URL("../bin/paseo-kit.mjs", import.meta.url).pathname;
  const run = (...a) => spawnSync(process.execPath, [bin, "other-plugins", ...a, "--plugin-dir", dir], { encoding: "utf8" });
  assert.equal(run("--check").status, 1);
  assert.equal(run().status, 0);
  assert.doesNotMatch(readFileSync(join(dir, "README.md"), "utf8"), /\[Vitals\]/);
  assert.equal(run("--check").status, 0);
});
