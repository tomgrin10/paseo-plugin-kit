#!/usr/bin/env node
// paseo-kit: tooling shared by Tom's Paseo plugins. CI-only; runtime modules reach users only as a plugin's vendored copy.
//   paseo-kit release-notes [--check] <tag> [--plugin-dir <dir>]
//   paseo-kit check-dist-tag [--plugin-dir <dir>]   wait for npm, fail if the dist-tag is wrong or a prerelease is latest
//   paseo-kit dist-tag [<version>]                  print the dist-tag a version publishes to (beta or latest)
//   paseo-kit vendor [--check] <module> <dir>       copy a shared runtime module into a plugin, or check the copy
//   paseo-kit other-plugins [--check] [--plugin-dir <dir>] [--readme <file>]  write (or check) the shared Other plugins section
import { readFileSync } from "node:fs";
import { main as releaseNotes } from "../release/release-notes.mjs";
import { expectedDistTag, waitForDistTags } from "../release/check-dist-tag.mjs";
import { main as vendor } from "../vendor/vendor.mjs";
import { main as otherPlugins } from "../other-plugins/other-plugins.mjs";

const [command, ...args] = process.argv.slice(2);
const pluginDir = () => {
  const at = args.indexOf("--plugin-dir");
  return at >= 0 ? args.splice(at, 2)[1] : ".";
};
const pkg = dir => JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));

if (command === "release-notes") releaseNotes(args);
else if (command === "dist-tag") console.log(expectedDistTag(args[0] ?? pkg(pluginDir()).version));
else if (command === "check-dist-tag") {
  const { name, version } = pkg(pluginDir());
  console.log(`Registry verified: ${name}@${version} is ${await waitForDistTags(name, version)}.`);
} else if (command === "vendor") vendor(args);
else if (command === "other-plugins") otherPlugins(args);
else {
  console.error("usage: paseo-kit <release-notes|dist-tag|check-dist-tag|vendor|other-plugins> ...");
  process.exit(2);
}
