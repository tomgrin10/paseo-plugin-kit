// other-plugins: every README gets the same list, minus itself, and the generator only touches its own section.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { applySection, renderSection, loadPlugins, START, END } from "../other-plugins/other-plugins.mjs";

test("plugins.mjs: alphabetical, unique, complete rows", () => {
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

test("applySection moves a section that sits after License to right before it", () => {
  const readme = "# X\n\n## License\n\nMIT\n\n## Other plugins\n\n- old\n";
  assert.equal(applySection(readme, "S"), "# X\n\nS\n\n## License\n\nMIT\n");
  const marked = applySection(readme, renderSection("paseo-defer"));
  assert.ok(marked.indexOf(END) < marked.indexOf("## License"));
  assert.equal(applySection(marked, renderSection("paseo-defer")), marked);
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

test("a plugin's vendored copy runs on its own, and --readme points at a README outside the package", () => {
  const root = mkdtempSync(join(tmpdir(), "kit-vendored-"));
  const bin = new URL("../bin/paseo-kit.mjs", import.meta.url).pathname;
  const pkg = join(root, "plugin");
  const copy = join(pkg, "scripts", "other-plugins");
  assert.equal(spawnSync(process.execPath, [bin, "vendor", "other-plugins", copy], { encoding: "utf8" }).status, 0);
  assert.match(readFileSync(join(copy, "other-plugins.mjs"), "utf8"), /^\/\/ Vendored from paseo-plugin-kit v/);
  assert.equal(spawnSync(process.execPath, [bin, "vendor", "--check", "other-plugins", copy], { encoding: "utf8" }).status, 0);
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "send-to-paseo" }));
  writeFileSync(join(root, "README.md"), "# Send to Paseo\n\n## License\n\nMIT\n");
  const run = (...a) => spawnSync(process.execPath, [join(copy, "other-plugins.mjs"), ...a, "--readme", "../README.md"], { cwd: pkg, encoding: "utf8" });
  assert.equal(run("--check").status, 1);
  assert.equal(run().status, 0, run().stderr);
  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert.doesNotMatch(readme, /\[Send to Paseo\]/);
  assert.match(readme, /\[Vitals\]/);
  assert.ok(readme.indexOf(END) < readme.indexOf("## License"));
  assert.equal(run("--check").status, 0);
});

test("the block is prettier-stable: a plugin that runs prettier on README.md keeps it byte for byte", async () => {
  const prettier = await import("prettier");
  const readme = applySection("# Transfer\n\nIntro.\n\n## Other plugins\n\n- old\n\n## License\n\nMIT\n", renderSection("paseo-transfer"));
  assert.equal(await prettier.format(readme, { parser: "markdown" }), readme);
  assert.equal(await prettier.format(readme, { parser: "markdown", proseWrap: "always", printWidth: 120 }), readme);
});
