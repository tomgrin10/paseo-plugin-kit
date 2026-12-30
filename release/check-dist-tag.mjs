import { readFileSync } from "node:fs";

const prerelease = version => version.includes("-");

// `npm:<package>` without a tag installs latest. While a package has no stable version, its newest prerelease belongs
// there, else that command stays at the first beta forever. From the first stable on, a prerelease goes to beta and
// is never latest. `published`: what npm has of the package, { tags, versions }; empty for a new package.
export function expectedDistTag(version, { tags = {}, versions = [] } = {}) {
  if (!prerelease(version)) return "latest";
  return [...versions, tags.latest].some(v => v && !prerelease(v)) ? "beta" : "latest";
}

export function checkDistTags(version, tags, versions = []) {
  const tag = expectedDistTag(version, { tags, versions });
  if (tag === "beta" && tags.latest === version) {
    throw Object.assign(new Error(`Prerelease ${version} is tagged latest, and there is a stable version`), { permanent: true });
  }
  if (tags[tag] !== version) throw new Error(`The ${tag} dist-tag is ${tags[tag]}, expected ${version}`);
  return tag;
}

const readRegistry = (name, fetchRegistry, timeoutMs) => fetchRegistry(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
  headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
  cache: "no-store",
  signal: AbortSignal.timeout(Math.max(1, Math.min(30000, timeoutMs))),
});

/** The dist-tag to publish a version to. Only npm's own "not found" means a new package: anything else is asked again, then an error. */
export async function chooseDistTag(name, version, {
  fetchRegistry = globalThis.fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
} = {}) {
  if (!prerelease(version)) return "latest";
  let last;
  for (const wait of [2000, 5000, 10000, 0]) {
    try {
      const response = await readRegistry(name, fetchRegistry, 30000);
      if (response.status === 404) return expectedDistTag(version);
      if (!response.ok) throw new Error(`Registry returned HTTP ${response.status}`);
      const metadata = await response.json();
      if (!metadata["dist-tags"] || !metadata.versions) throw new Error("Registry answered without versions");
      return expectedDistTag(version, { tags: metadata["dist-tags"], versions: Object.keys(metadata.versions) });
    } catch (error) {
      last = error;
    }
    if (wait) await sleep(wait);
  }
  throw new Error(`Can't choose the dist-tag for ${name}@${version}: ${last.message}`, { cause: last });
}

// One deadline covers npm processing, content visibility and tag propagation, including on reruns.
// Dependencies are injectable so tests exercise the full wait without network access or real delays.
export async function waitForDistTags(name, version, {
  integrity,
  timeoutMs = 15 * 60 * 1000,
  fetchRegistry = globalThis.fetch,
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
} = {}) {
  const deadline = now() + timeoutMs;
  let delay = 5000;
  let last = new Error("Could not read registry metadata");
  while (now() < deadline) {
    try {
      const response = await readRegistry(name, fetchRegistry, deadline - now());
      if (!response.ok) throw new Error(`Registry returned HTTP ${response.status}`);
      const metadata = await response.json();
      const tags = metadata["dist-tags"] ?? {}, versions = Object.keys(metadata.versions ?? {});
      // Do not wait out a channel violation, even if package contents are still processing.
      if (expectedDistTag(version, { tags, versions }) === "beta" && tags.latest === version) checkDistTags(version, tags, versions);
      if (integrity !== undefined) {
        const remote = metadata.versions?.[version]?.dist?.integrity;
        if (!remote) throw new Error(`Registry contents for ${name}@${version} are not available yet`);
        if (remote !== integrity) {
          throw Object.assign(new Error(`${name}@${version} has different contents. Release a new version; do not rewrite the tag.`), { permanent: true });
        }
      }
      return checkDistTags(version, tags, versions);
    } catch (error) {
      if (error.permanent) throw error;
      last = error;
    }
    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(delay, remaining));
    delay = Math.min(delay * 2, 30000);
  }
  throw new Error(`Registry verification timed out for ${name}@${version}: ${last.message}`, { cause: last });
}

if (process.argv[1]?.endsWith("check-dist-tag.mjs")) {
  const { name, version } = JSON.parse(readFileSync("package.json", "utf8"));
  console.log(`Registry verified: ${name}@${version} is ${await waitForDistTags(name, version)}.`);
}
