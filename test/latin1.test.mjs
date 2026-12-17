// modules-are-latin1: a plugin compiles its server from source with Paseo's esbuild, and its worker holds the whole bundle
// as one V8 string, stored one byte a character only when every character is U+00FF or below. esbuild escapes string and
// template literals, but keeps many comments as written and leaves regex literals alone, so one arrow in a vendored
// module's comment doubles the bundle in memory (about 4 MB in Follow-up, 2026-12-17). So outside string and template
// literals, the kit's modules write comments in ASCII (-> ... -) and regex characters as \u escapes.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["node_modules", ".git", "test", "docs", "release", "release-notes", "changes", "other-plugins", "bin", "vendor"]);
const files = [];
const walk = dir => { for (const e of readdirSync(dir, { withFileTypes: true })) { if (SKIP.has(e.name)) continue; const f = join(dir, e.name); if (e.isDirectory()) walk(f); else if (/\.(ts|tsx|mjs|js)$/.test(f)) files.push(f); } };
walk(root);
/**
 * Lines with a character above U+00FF outside a string or template literal (in code, a comment or a regex). A small
 * scanner: strings, templates with nested `${}`, line and block comments, and a regex where an operand can't be.
 */
export function wideOutsideStrings(source) {
  const lines = new Set(); let line = 1; let i = 0; const n = source.length;
  const flag = c => { if (c.codePointAt(0) > 0xff) lines.add(line); };
  const braces = []; // for each open `${`, the brace depth it returns to the template at
  let depth = 0; let prev = ""; // last significant character, to tell a regex from a division
  const template = () => { // at the char after a backtick or a closing `}` of `${}`
    while (i < n) { const c = source[i];
      if (c === "\\") { i += 2; continue; }
      if (c === "\n") line++;
      if (c === "`") { i++; prev = "a"; return; }
      if (c === "$" && source[i + 1] === "{") { i += 2; braces.push(depth); depth++; prev = "("; return; }
      i++; }
  };
  while (i < n) {
    const c = source[i];
    if (c === "\n") { line++; i++; continue; }
    if (c === "/" && source[i + 1] === "/") { while (i < n && source[i] !== "\n") flag(source[i++]); continue; }
    if (c === "/" && source[i + 1] === "*") { i += 2; while (i < n && !(source[i] === "*" && source[i + 1] === "/")) { if (source[i] === "\n") line++; flag(source[i++]); } i += 2; continue; }
    if (c === "\"" || c === "'") { i++; while (i < n && source[i] !== c && source[i] !== "\n") i += source[i] === "\\" ? 2 : 1; i++; prev = "a"; continue; }
    if (c === "`") { i++; template(); continue; }
    if (c === "{") { depth++; prev = c; i++; continue; }
    if (c === "}") { depth--; if (braces.length && braces[braces.length - 1] === depth) { braces.pop(); i++; template(); continue; } prev = c; i++; continue; }
    if (c === "/" && !/[\w$)\]]/.test(prev)) { i++; let cls = false; while (i < n && source[i] !== "\n") { const r = source[i]; flag(r); if (r === "\\") { i += 2; continue; } if (r === "[") cls = true; else if (r === "]") cls = false; else if (r === "/" && !cls) break; i++; } i++; while (/[a-z]/.test(source[i] ?? "")) i++; prev = "a"; continue; }
    if (!/\s/.test(c)) { flag(c); prev = c; }
    i++;
  }
  return [...lines].sort((a, b) => a - b);
}

test("modules-are-latin1: no module has a character above U+00FF outside a string or template literal", () => {
  assert.ok(files.length > 10, "the modules were found");
  const bad = files.flatMap(f => wideOutsideStrings(readFileSync(f, "utf8")).map(n => `${f.slice(root.length)}:${n}`));
  assert.deepEqual(bad, [], `write comments in ASCII and regex characters as \\u escapes:\n${bad.join("\n")}`);
});

test("wideOutsideStrings finds a comment or regex character and ignores one in a string", () => {
  assert.deepEqual(wideOutsideStrings('const a = "Settings → General";\n// Settings → General\nconst re = /[‘]/;\n'), [2, 3]);
});
