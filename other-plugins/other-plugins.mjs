// The "Other plugins" README section, generated from plugins.mjs so every plugin shows the same list.
// A plugin vendors this folder (`paseo-kit vendor other-plugins scripts/other-plugins`) and runs the copy:
//   node scripts/other-plugins/other-plugins.mjs [--check] [--plugin-dir <dir>] [--readme <file>]
// It writes the block between the markers in the README, right before "## License" (the first time it replaces a
// hand-written "## Other plugins" section and adds the markers). --check fails when the README differs.
// <dir> (default: the current directory) holds the package.json whose name is left out of the list; <file> defaults
// to <dir>/README.md.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PLUGINS } from "./plugins.mjs";

export const START = "<!-- other-plugins:start (generated from paseo-plugin-kit's other-plugins/plugins.mjs; refresh with `npm run readme:other-plugins`) -->";
export const END = "<!-- other-plugins:end -->";
const IGNORE_START = "<!-- prettier-ignore-start -->";
const IGNORE_END = "<!-- prettier-ignore-end -->";

export function loadPlugins() {
  return PLUGINS;
}

const cell = text => text.replace(/\|/g, "\\|");

/** The section for the plugin published as `self` (its npm package name): every other plugin, in list order. */
export function renderSection(self, plugins = PLUGINS) {
  const rows = plugins.filter(p => p.package !== self).map(p => {
    const icon = `https://raw.githubusercontent.com/${p.repo}/main/${p.icon}`;
    const href = p.page ?? `https://github.com/${p.repo}`;
    return `| <a href="${href}"><img src="${icon}" width="32" height="32" alt=""></a> | [${cell(p.name)}](${href}) | ${cell(p.line)} |`;
  });
  // Inside prettier-ignore, so plugins that run prettier on README.md (Transfer) keep the table as written instead of
  // padding every cell; the blank lines around each comment are where prettier would put them.
  return [START, "", IGNORE_START, "", "## Other plugins", "", "| | Plugin | What it does |", "| --- | --- | --- |", ...rows, "", IGNORE_END, "", END].join("\n");
}

/** README text with the section in place: always right before "## License" when there is one, else where it was, else at the end. */
export function applySection(readme, section) {
  let text = readme;
  let at = -1;
  const start = text.indexOf("<!-- other-plugins:start");
  const end = text.indexOf(END);
  if (start >= 0 && end > start) {
    at = start;
    text = text.slice(0, start) + text.slice(end + END.length).replace(/^\n+/, "");
  } else {
    const heading = text.search(/^## Other plugins\s*$/m);
    if (heading >= 0) {
      const after = text.slice(heading + 1).search(/^## /m);
      const stop = after >= 0 ? heading + 1 + after : text.length;
      at = heading;
      text = text.slice(0, heading) + text.slice(stop);
    }
  }
  const license = text.search(/^## License\s*$/m);
  if (license >= 0) at = license;
  if (at < 0 || at >= text.length) return text.replace(/\n*$/, "\n\n") + section + "\n";
  const head = text.slice(0, at).replace(/\n*$/, "\n\n");
  return head + section + "\n\n" + text.slice(at).replace(/\n+$/, "\n");
}

export function main(args) {
  const check = args.includes("--check");
  const option = flag => {
    const at = args.indexOf(flag);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const dir = option("--plugin-dir") ?? ".";
  const { name } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const file = option("--readme") ?? join(dir, "README.md");
  const before = readFileSync(file, "utf8");
  const after = applySection(before, renderSection(name));
  if (before === after) return console.log("Other plugins: up to date.");
  if (check) {
    console.error(`${file}: the Other plugins section is out of date. Run \`npm run readme:other-plugins\` and commit the result.`);
    process.exit(1);
  }
  writeFileSync(file, after);
  console.log(`Other plugins: ${file} updated.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
