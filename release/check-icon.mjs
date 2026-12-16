// The registry shows a plugin's icon from the manifest `icon` of the pinned npm version (the family never sets
// listing.icon). So a release whose package lacks that file, or ships something that isn't a 256 x 256 PNG, puts a
// letter tile or a broken image on paseo.sh and in Paseo's plugin list. This check fails such a release before publish.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, normalize } from "node:path";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function pngSize(bytes) {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG) || bytes.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

// packedFiles: the paths `npm pack --dry-run --json` lists, relative to the plugin dir.
export function checkIcon(dir, packedFiles) {
  const manifestPath = join(dir, "paseo-plugin.json");
  if (!existsSync(manifestPath)) throw new Error("no paseo-plugin.json in the plugin directory");
  const { icon } = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (typeof icon !== "string" || !icon) throw new Error('paseo-plugin.json has no "icon"; set it to "assets/icon.png"');
  if (/^[a-z]+:/i.test(icon)) throw new Error(`paseo-plugin.json "icon" must be a file in the package, not a URL (${icon})`);
  const rel = normalize(icon).replace(/^\.\//, "");
  if (!packedFiles.includes(rel)) throw new Error(`the package doesn't ship its icon ${rel}; add its folder to package.json "files"`);
  const file = join(dir, rel);
  if (!existsSync(file)) throw new Error(`the icon ${rel} is missing`);
  const size = pngSize(readFileSync(file));
  if (!size) throw new Error(`the icon ${rel} is not a PNG`);
  if (size.width !== 256 || size.height !== 256) throw new Error(`the icon ${rel} is ${size.width}x${size.height}; render it at 256x256`);
  // The family's source icon lives at assets/icon.png (README header, guide). A manifest pointing at another file must
  // ship the same image, or the registry shows a different icon from the repo's.
  const source = join(dir, "assets/icon.png");
  if (rel !== "assets/icon.png" && existsSync(source) && !readFileSync(source).equals(readFileSync(file))) {
    throw new Error(`the manifest icon ${rel} differs from assets/icon.png; point "icon" at assets/icon.png`);
  }
  return rel;
}

export function packedFiles(dir) {
  const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(out)[0].files.map(f => f.path);
}
