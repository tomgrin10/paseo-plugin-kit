# How a plugin in this family looks

Every Paseo plugin built on this kit should look and behave like one family: the same repo layout, the same README
shape, the same About fields, the same icon style and the same release flow. This guide says what each plugin needs,
with the plugin that does it best today as the example.

Plugins it covers: Attach Secrets (`paseo-attach-secrets`), Defer (`paseo-defer`), Dictation (`paseo-dictation`),
Follow-up (`paseo-follow-up`), Navigator (`paseo-switcher`), Send to Paseo (`send-to-paseo`), Smart Session
(`paseo-smart-session`), Transcript Search (`paseo-transcript-search`), Transfer (`paseo-transfer`) and Vitals
(`paseo-vitals`). Archived: `paseo-session-guard`, `paseo-graphite`, `paseo-dispatch` (see [Archived plugins](#archived-plugins)).

Contents:

1. [Names and ids](#1-names-and-ids)
2. [GitHub About](#2-github-about)
3. [Icon](#3-icon)
4. [README](#4-readme)
5. [Screenshots and media](#5-screenshots-and-media)
6. [Repo files](#6-repo-files)
7. [package.json](#7-packagejson)
8. [paseo-plugin.json and OVERVIEW.md](#8-paseo-pluginjson-and-overviewmd)
9. [In the product](#9-in-the-product)
10. [CI and publishing](#10-ci-and-publishing)
11. [Releases and notes](#11-releases-and-notes)
12. [Registry listing and the paseo.sh page](#12-registry-listing-and-the-paseosh-page)
13. [Archived plugins](#archived-plugins)
14. [Checklist for a new plugin](#checklist-for-a-new-plugin)

---

## 1. Names and ids

One plugin has five names. Keep them derived from one slug.

| Name | Rule | Example (Vitals) |
| --- | --- | --- |
| Slug | Short, lowercase, hyphenated noun for what it is | `vitals` |
| Display name | Title case words, no "Paseo" | `Vitals` |
| GitHub repo and npm package | `paseo-<slug>` | `paseo-vitals` |
| Manifest `id` | `<slug>` | `vitals` |
| Registry id and page | `tomgrin10/<slug>`, `https://paseo.sh/plugins/tomgrin10/<slug>` | `tomgrin10/vitals` |

Legacy exceptions stay as they are, because renaming an id or package loses users' data or update path: `send-to-paseo`
(no `paseo-` prefix), Defer's manifest id `paseo-defer` and Navigator's `paseo-switcher` (the plugin was renamed; the
package and id kept the old name, and the README says so in its first paragraph). A new plugin never adds an exception.

## 2. GitHub About

Example: **Follow-up** (the only repo with topics today).

| Field | Value |
| --- | --- |
| Description | One sentence in user words, the same text as `package.json` `description` (the registry shows the npm description on the plugin's card, so the two must agree). No "Requires Paseo X" in it; that belongs in the README. |
| Website | The official plugin page: `https://paseo.sh/plugins/tomgrin10/<slug>`. Before the plugin is listed, leave it empty rather than pointing at npm or the repo. |
| Topics | `paseo`, `paseo-plugin`, then 2 to 6 subject topics (`pull-requests`, `monitoring`, `dictation`, …). Add `claude-code` / `codex` only when the plugin is about those agents. |
| Social preview | A 1280×640 PNG made from the README cover image (default UI, synthetic data) with the icon and display name. Upload it in Settings → Social preview. |
| Releases | Shown in the sidebar (GitHub's default). Packages and Deployments hidden. |
| Issues | On. Discussions off. |

Example About, written for a fictional plugin:

```
Description: Pin notes to a Paseo workspace and see them beside every agent in it.
Website:     https://paseo.sh/plugins/tomgrin10/notes
Topics:      paseo, paseo-plugin, notes, workspaces
```

## 3. Icon

Every plugin has an icon, and every icon belongs to one family. It's the first thing people see in Paseo's plugin list
and on paseo.sh, so a missing or off-family icon reads as an unfinished plugin.

**Where it shows**

| Place | Source | Size it's seen at |
| --- | --- | --- |
| Paseo's Settings → Plugins (Browse, Installed, plugin page, related) | The registry's icon (manifest `icon` of the pinned version) | 32 and 48 px |
| paseo.sh cards, plugin page, related list | The same registry icon | 24, 36 and 56 px |
| README, first line | `assets/icon.png` via `raw.githubusercontent.com/.../main/assets/icon.png` | 80 px |
| GitHub social preview | Drawn into the 1280×640 preview | about 160 px |

**Files**

- `assets/icon.svg`: the source, 256×256 viewBox, with a `<title>` holding the display name.
- `assets/icon.png`: 256×256 PNG rendered from the SVG, transparent outside the tile. Ship it in the package
  (`assets/` is in `files`) and point the manifest at it.
- Hosts read the registry's icon: `listing.icon` if the record sets one, else the manifest `icon` of the pinned npm
  version. So a new icon reaches paseo.sh and Paseo with the plugin's next npm release (a patch is enough), once the
  registry bumps to it. Never set `listing.icon`: it goes stale on the next redesign.
- Hosts draw the tile at 24, 32, 36, 48 and 56 px, round it at 21 to 25% and add a 1 px border; the icon's own 20%
  corner sits inside every host's radius, so it clips cleanly, and still looks right on its own in the README.

**Family rules**

- **Tile**: 256 px, 20% corner (`rx` 52), dark slate gradient `#232a33` → `#191e25` in both themes, with a 1 px light
  hairline (`rgba(255,255,255,0.08)`) so it holds on dark pages.
- **Glyph**: drawn on a 24-unit grid at 7× (44 px margin), round 2.25-unit strokes (about 1 px at 16 px), warm white
  ink `#f4f1ea`. Original drawings, no icon-set paths, so the icon itself needs no third-party notice.
- **One accent element per icon**: the part that says what the plugin does. Accents share one lightness and chroma
  (OKLCH 0.79 / 0.125); only the hue changes per plugin.
- **Icon-set notices follow the code, not the icon.** When a plugin's own code ships an icon set's paths (Navigator's
  `client/switcher.ts` draws Lucide paths; Send to Paseo's extension uses Lucide's settings icon), keep that set's
  license notice in the repo and the package (`assets/LICENSE.lucide`, or one root `THIRD_PARTY_NOTICES.md`). Drop it
  only when nothing ships the set's paths; naming an icon from Paseo's own set (`icon: "clock"`) ships no paths.
- Check it at 16, 24, 48 and 128 px on light and dark before shipping.

| Plugin | Accent | What the glyph says |
| --- | --- | --- |
| Follow-up | `#c7a8ff` | the loop mark: a thread that goes out and comes back; the dot is what's left to do |
| Attach Secrets | `#dfb453` | a password field: the value stays masked |
| Defer | `#56c9fb` | a clock that runs forward: send it later |
| Send to Paseo | `#73d297` | a pull request with work leaving it for an agent |
| Smart Session | `#fba26f` | a pace gauge: how fast the session is being used |
| Navigator | `#33d3d3` | back and forward through where you've been |
| Transcript Search | `#b0c666` | lines of a conversation under a lens |
| Transfer | `#93b9ff` | two hosts, the workspace going from one to the other |
| Vitals | `#ff98a1` | three meters: CPU, RAM, disk |
| Dictation | `#f09ad4` | a microphone |

A new plugin picks an unused hue at the same lightness and chroma and draws its glyph to the same grid and stroke.
Follow-up keeps its own loop mark, matched to the family in stroke weight, dot size and tile.

## 4. README

Examples: **Follow-up** for the opening (icon, tagline, cover, demo) and **Vitals** / **Defer** for the badge row,
light/dark hero and section order.

The README is product documentation for someone deciding whether to install. Plain, concrete and short: what it does,
what it looks like, how to install, how to use, what it touches. No release notes, no history of the plugin, no internal
terms.

### Skeleton

````markdown
<img src="https://raw.githubusercontent.com/tomgrin10/paseo-<slug>/main/assets/icon.png" width="80" height="80" alt="<Name> icon">

# <Name>

[![npm version](https://img.shields.io/npm/v/paseo-<slug>?style=for-the-badge&color=cb3837)](https://www.npmjs.com/package/paseo-<slug>)
[![npm downloads](https://img.shields.io/npm/dm/paseo-<slug>?style=for-the-badge&color=cb3837)](https://www.npmjs.com/package/paseo-<slug>)
[![Paseo](https://img.shields.io/badge/Paseo-%E2%89%A5%20<min>-8A63D2?style=for-the-badge)](https://paseo.sh/plugins/tomgrin10/<slug>)
[![License](https://img.shields.io/github/license/tomgrin10/paseo-<slug>?style=for-the-badge&color=2563eb)](LICENSE)

**<Tagline, optional, under eight words.>**

<One to three sentences: what it does for the reader, in their words.>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/media/<slug>-hero-light.png">
  <img alt="<What the screenshot shows, concretely>" src="docs/media/<slug>-hero.png">
</picture>

<sub>Screenshots use synthetic workspaces and data.</sub>

## Install

```sh
paseo plugin install npm:paseo-<slug>
```

Or press Install on its [plugin page](https://paseo.sh/plugins/tomgrin10/<slug>). Needs Paseo <min> or later<, plus any
other requirement>.

## Use

## How it works

## For agents

## Data and access

## Development

<!-- other-plugins:start … -->
## Other plugins
(generated: npm run readme:other-plugins)
<!-- other-plugins:end -->

## License
````

### Section rules

| Section | Rule | Best example |
| --- | --- | --- |
| Icon line | 80×80, absolute raw URL (it also renders on npm) | Follow-up |
| H1 | The display name, not the package name | Follow-up, Attach Secrets, Dictation |
| Badges | Exactly the four above, in that order, `for-the-badge` style. `<min>` equals `requirements.paseo` in the manifest. Send to Paseo adds a fifth (Chrome Web Store). | Vitals, Defer |
| Opening | Problem and outcome in user words. No feature list here. | Vitals ("How is this machine doing, and who is using it?") |
| Hero | One cover image of the default UI, light and dark via `<picture>`, real alt text | Defer, Vitals, Transfer |
| Data note | One `<sub>` line saying the screenshots use synthetic data | Send to Paseo |
| Install | `npm:` form first, then the plugin page. Requirements right under it (Paseo version, Node, OS, "run on each host"). | Transfer, Attach Secrets |
| Use | Short paragraphs led by a bold name, one GIF or screenshot each where it helps | Vitals, Navigator |
| How it works | Numbered steps when there's a flow | Attach Secrets, Dictation |
| For agents | Every agent tool, one bullet each: name, what it does, its limits | Attach Secrets, Transfer |
| Data and access | What it reads, stores and sends, and where | Vitals, Defer |
| Development | `npm ci`, `npm run verify`, `paseo plugin install .`, the reload command, fixture or demo mode used for screenshots | Vitals |
| Other plugins | The generated block below, never hand-edited | Every plugin, once aligned |
| License | `[MIT](LICENSE) © 2026 <author>.`, or the adapted-from line for a plugin built on someone else's | Transcript Search, Transfer |

### Other plugins (shared block)

Every README ends with the same block before License: a table of the other plugins, each with its icon, its name
linked to its official plugin page (its repo until it's listed) and one line on what it does. Archived plugins are left
out. The plugin's own row is left out too.

The block is generated, so it can't drift between repos. The kit isn't on npm, and some plugins ban git dependencies
(`allow-git=none` in `.npmrc`), so every plugin **vendors** the generator like any other kit module and runs its copy:

- The source is [`other-plugins/plugins.mjs`](../other-plugins/plugins.mjs) in this kit: name, npm package, repo,
  plugin page, icon path in the repo, and the one line. Alphabetical by name.
- The plugin keeps a copy in `scripts/other-plugins/` (two files, headed "Vendored from paseo-plugin-kit vX.Y.Z") and
  one script in package.json:

  ```jsonc
  "scripts": {
    "readme:other-plugins": "node scripts/other-plugins/other-plugins.mjs"
  }
  ```

  Send to Paseo, whose package lives in `plugin/` and README at the repo root, adds `--readme ../README.md`.
- `npm run readme:other-plugins` writes the block between `<!-- other-plugins:start … -->` and
  `<!-- other-plugins:end -->`, right before `## License` (the first run replaces a hand-written "## Other plugins"
  section and adds the markers). `npm run readme:other-plugins -- --check` fails when the README is out of date; add it
  to `npm run verify`.
- `scripts/` isn't in package.json `files`, so the copy never ships to users.

**To refresh it everywhere** (a plugin is added, renamed, listed or archived):

1. Edit `other-plugins/plugins.mjs` here and release the kit (`vX.Y.Z` tag).
2. In each plugin, vendor that tag's copy, the same way the plugin vendors its other kit modules:
   - plugins with the kit in devDependencies (Defer, Smart Session, Transcript Search, Transfer, Vitals, Send to Paseo):
     bump the pin, `npm install`, then `npx paseo-kit vendor other-plugins scripts/other-plugins`;
   - plugins without it (Follow-up, Attach Secrets, Dictation, Navigator): from a checkout of the kit at that tag,
     `node <kit>/bin/paseo-kit.mjs vendor other-plugins scripts/other-plugins`. Where CI checks vendored copies against
     the kit tag their headers name (Follow-up's `vendored-kit-matches-its-tag`), bump that tag in the same PR.
3. `npm run readme:other-plugins` and commit the README with the copy. One PR per repo, in one round.

Icons come from each repo's `main` branch, so a new icon shows in every README as soon as it's merged, with no refresh.

What it looks like (from the Vitals README):

| | Plugin | What it does |
| --- | --- | --- |
| <img src="https://raw.githubusercontent.com/tomgrin10/paseo-defer/main/assets/icon.png" width="32" height="32" alt=""> | [Defer](https://paseo.sh/plugins/tomgrin10/defer) | Send a message to an agent later: after a delay, at a set time, or when your usage resets. |
| <img src="https://raw.githubusercontent.com/tomgrin10/paseo-follow-up/main/assets/icon.png" width="32" height="32" alt=""> | [Follow-up](https://paseo.sh/plugins/tomgrin10/follow-up) | Every agent, one inbox: what all your agents need from you, ranked. |
| … | … | … |

### Writing

- Second person, present tense, plain words. Say what the user sees and can do.
- No em dashes, no emoji, no "seamless", "powerful", "simply". No PR numbers or internal names.
- Name buttons and menus exactly as the UI does, in bold: **Defer**, **Settings → Plugins → Vitals**.
- Version-dependent behaviour says the version: "On Paseo 0.20 and later, …".
- The README is updated in the same PR as the feature, and checked again at every release (see [Releases](#11-releases-and-notes)).

## 5. Screenshots and media

Example: **Vitals** (demo mode with a fixture host) and **Transfer** (real runs between two local test hosts).

- **Default UI only.** README, cover, social preview, plugin page media and release-note images show what a user sees
  with default settings. Beta or opt-in features never appear on them, even when they look better.
- **Synthetic data only.** Invented workspaces, repos, hosts and people (`example/app`, `acme`, `dev-box`, `alice`).
  Never a real hostname, repo, PR number or title, not even a near-copy. Build a fixture or demo mode for it, as Vitals
  (`PASEO_VITALS_FIXTURE`) and Smart Session do, and say so in the `<sub>` line.
- **Light and dark.** Store `docs/media/<slug>-<what>.png` (dark) and `-light.png`, and show them with `<picture>`.
- **Files** live in `docs/media/` and ship in the package (`docs/media/` in `files`) so the manifest can reference them.
- **Every other screenshot lives in `docs/screenshots/<topic>/`**: PR evidence, before/after pairs, review renders,
  store listings. One folder per repo, never `docs/pr/`, `docs/evidence/`, `.github/pr-media/` or a new folder per
  feature. It stays out of `files`, so it never ships. Same data rules as above.
- **Manifest `media`**: cover first (cards use the first image), then a GIF of the main flow, then 2 to 4 screens,
  then mobile. Videos are HTTPS URLs pinned to a commit (jsDelivr), as Follow-up does.
- **Alt text** says what's on screen in a sentence, with the real labels and numbers shown.
- **GIFs** show one flow, under 15 seconds, with a visible cursor. Sped-up waits are labelled ("plays the waits at 4×").

## 6. Repo files

Example: **Attach Secrets** (newest, cleanest layout), plus `changes/` from Follow-up and `ci.yml` from Defer.

```
.github/workflows/ci.yml           # npm ci + npm run verify on PRs and main
.github/workflows/publish-npm.yml  # calls the kit's reusable workflow (keep this filename)
assets/icon.svg, icon.png               # the family icon (section 3)
changes/README.md                  # how to write a release-note fragment
client/ server/ shared/            # code
docs/media/                        # README and listing images
docs/screenshots/<topic>/          # every other screenshot (PR evidence, renders); not shipped
release-notes/<version>.md         # curated notes for each stable and rc
tests/
index.client.tsx, index.server.ts
paseo-plugin.json
OVERVIEW.md                        # the plugin page text, shipped in the package
README.md
AGENTS.md                          # agent instructions: public-repo rules, screenshot folders, invariants, how to verify
CLAUDE.md                          # one line: see AGENTS.md
PRODUCT.md, DESIGN.md              # who it's for, design rules (when the plugin has UI)
LICENSE                            # MIT
package.json, package-lock.json, tsconfig.json, .gitignore
```

- **LICENSE**: MIT, `Copyright (c) <year> <author>`. A plugin adapted from someone else's keeps their notice too and
  says so in the README's License section.
- **AGENTS.md** starts with the "Public repo: no real identifiers" and "Screenshots" sections (copy both from this
  kit's AGENTS.md), then the plugin's invariants, each with the test that guards it.
- No local-only files in the repo: no symlinks, caches, state dumps or files generated from a real setup.

## 7. package.json

Example: **Vitals**.

```jsonc
{
  "name": "paseo-<slug>",
  "version": "1.0.0",
  "description": "<the same sentence as the GitHub About description>",
  "type": "module",
  "license": "MIT",
  "author": "<author>",
  "homepage": "https://github.com/tomgrin10/paseo-<slug>#readme",
  "repository": { "type": "git", "url": "git+https://github.com/tomgrin10/paseo-<slug>.git" },
  "bugs": "https://github.com/tomgrin10/paseo-<slug>/issues",
  "keywords": ["paseo", "paseo-plugin", "<subject>", "<subject>"],
  "files": [
    "paseo-plugin.json", "OVERVIEW.md", "assets/",
    "index.client.tsx", "index.server.ts", "client/", "server/", "shared/",
    "docs/media/"
  ],
  "scripts": {
    "test": "…",
    "typecheck": "tsc --noEmit",
    "readme:other-plugins": "node scripts/other-plugins/other-plugins.mjs",
    "verify": "npm run typecheck && npm test && npm run readme:other-plugins -- --check"
  },
  "devDependencies": { "paseo-plugin-kit": "github:tomgrin10/paseo-plugin-kit#vX.Y.Z" }
}
```

- The kit isn't on npm. A plugin either pins it as a git devDependency (above) or, when its `.npmrc` has
  `allow-git=none` (Follow-up, Attach Secrets, Dictation), leaves it out and vendors kit modules from a kit
  checkout at a tag. Either way the plugin runs only its vendored copies, never the kit itself.

- `keywords` match the GitHub topics.
- `files` is an allowlist: everything the plugin loads at runtime, the manifest's icon and media, and `OVERVIEW.md`.
  Never tests, fixtures or evidence folders.
- `npm run verify` is the one command CI and the publish workflow run.

## 8. paseo-plugin.json and OVERVIEW.md

Example: **Transfer**.

```json
{
  "id": "<slug>",
  "name": "<Name>",
  "icon": "assets/icon.png",
  "description": "<Two or three sentences: what it does and what the user sees, in their words.>",
  "media": ["docs/media/<slug>-hero.png", "docs/media/<slug>-flow.gif", "docs/media/<slug>-screen.png"],
  "requirements": { "paseo": ">=0.14.0" }
}
```

- `requirements.paseo` is the lowest version the plugin is tested on, and the README badge and Install line say the same.
- `OVERVIEW.md` is the plugin's page in Paseo and on paseo.sh. Ship it in the package: when it's missing, the
  registry writes its own overview, which drifts from the README. Shape: `# <Name>`, the tagline, a short intro, a
  "What it does" list of bold-led bullets, then what it never does on its own. Examples: Follow-up, Attach Secrets.

## 9. In the product

- **Agent parity.** Every human action is also an agent tool, with the same checks and the same audit trail. No
  human-only actions. List the tools in the README's "For agents" section. Example: Attach Secrets (list and delete,
  both scoped to the agent's own workspace).
- **Report a bug.** Use the kit's `report-issue` module (vendored), so every plugin's bug report looks and works the same.
- **Settings** use the kit's settings feeds, with a Display section that can hide each surface (pill, sidebar row) the
  plugin adds. Command Center entries and slash commands keep working when a surface is hidden.
- **Works with Follow-up.** A failure or warning the user must act on goes to Follow-up's Needs you through
  `call-plugin` when Follow-up is installed, instead of a toast or banner of its own. Examples: Defer (failed sends),
  Transfer (a stopped transfer), Vitals (RAM or disk at 95%).
- **Plain UI words.** No invented concept names or metaphors in labels; show the content itself.
- **Prefer an existing surface** to a new one: a row in an existing list, an item in an existing menu.
- **Every Paseo version it claims.** The UI is rendered and checked on each Paseo version in `requirements` up to the
  current one, in light and dark, on desktop and phone width.

## 10. CI and publishing

Example: **Transfer** and **Dictation** (they call the kit's workflow; the others still carry an older inline copy).

- `ci.yml` runs `npm ci` and `npm run verify` on every PR and on main.
- `publish-npm.yml` is the thin caller from the [kit README](../README.md#use-it-in-a-plugin), pinned to a kit tag,
  with the kit devDependency (if the plugin has one) on the same tag. Keep the filename: npm's trusted publisher names it.
- A plugin with its own working trusted-publishing workflow keeps it (same filename, trusted publishing and checks):
  one whose `.npmrc` sets `allow-git=none` (Attach Secrets, Follow-up), or one whose release the kit workflow doesn't
  cover (Smart Session's beta notes from `changes/`, Send to Paseo's `plugin/` package and Chrome extension).
- npm **trusted publishing** (OIDC, no npm token in secrets), which also gives every version **provenance**. The npm
  trusted publisher is set to this repo, `publish-npm.yml`, and the `npm` environment if the repo uses one.
- A tag `vX.Y.Z` (or `vX.Y.Z-beta.N` / `-rc.N`) on main is the only way to publish. The workflow checks the tag is on
  main and matches `package.json`, runs verify, publishes to the right dist-tag (prereleases on `latest`
  until the first stable, so `npm:<package>` always installs the newest version there is; then on `beta`, never `latest`), verifies the registry, then creates the GitHub release with its notes.

## 11. Releases and notes

Example: **Follow-up** (fragments, curated stable notes) and **Defer** (short stable notes).

### Flow

1. **Every user-visible PR adds a fragment** in `changes/<branch>.md`: one to three `- ` bullets in user words. Pure
   refactors, tests and CI need none.
2. **Betas first.** Every change ships as `vX.Y.Z-beta.N` before any stable. A beta's GitHub release lists its
   fragments. Betas install quietly.
3. **Patch** (`X.Y.Z`, fixes only): beta, then stable, once the beta has run.
4. **Minor or major**: cut `X.Y.0-rc.N` with the final curated notes, and wait until those notes are approved. Only then
   the stable. Until then, fixes fold into that minor.
5. **A stable ships only code that ran as a beta or rc.** No new commits between the last prerelease and the stable
   except the version bump and notes.
6. **README updated each release.** Before the stable, fold every new feature into the README (and OVERVIEW.md and the
   media if the UI changed). Product docs, never release notes.

### Notes format

`release-notes/<version>.md`, used for the GitHub release body:

```markdown
<One sentence: the headline of this release, in user words.>

### New

- <What the user can now do.>

### Improved

- <What works better, and where.>

### Fixed

- <What was wrong, in the user's terms, and that it's fixed.>
```

- Omit empty sections. No PR numbers, file names, internal terms, emoji or em dashes.
- **Every stable update carries notes.** A stable release never goes out with an empty or auto-generated body
  ("What's Changed" lists are for nobody). A plugin that shows its own update prompt shows these notes as What's new.
- The workflow appends the Install block:

  ```markdown
  ## Install

  ```
  paseo plugin install npm:paseo-<slug>
  ```

  Already installed: `paseo plugin update <id>`.
  Needs Paseo <min> or newer.
  ```

- Big releases may group bullets under feature headings and add a screenshot per heading (default UI only), as
  Follow-up 2.8.0 does.

## 12. Registry listing and the paseo.sh page

Example: **Defer** (no overrides; everything comes from the package).

- The listing is `plugins/tomgrin10/<slug>.json` in the Paseo plugin registry. npm releases reach it through the
  registry's automatic bump PRs; nothing to do per release.
- **Name, icon, media and description come from the package**: manifest `name`, `icon` and `media`, and the npm
  `description`. Don't add `listing` overrides; when one exists, remove it once the package carries the right value.
- **Overview** comes from the package's `OVERVIEW.md`. With it shipped, the registry drops its own copy on the next bump.
- **Categories**: one to three from the registry's `categories.json`, by where someone would look for it (`utils`,
  `workspaces`, `git`, `orchestration`, `sidebar`, `daemon-management`).
- The page `https://paseo.sh/plugins/tomgrin10/<slug>` is the plugin's website everywhere: GitHub About, the README's
  Paseo badge, the Install line.

## Archived plugins

An archived plugin keeps pointing people to where its work lives now:

- GitHub: archived, description starts with "Archived:" and names the successor, **website is the successor's
  official plugin page** (`https://paseo.sh/plugins/tomgrin10/<successor>`), or its repo when it has no page.
- README: a `> [!NOTE]` at the top saying it's archived and where to go instead.
- Registry: delisted, or left with a note, as the registry maintainers prefer.
- Removed from `other-plugins/plugins.mjs`, so it drops out of every Other plugins block on the next refresh.

Today: `paseo-session-guard` (successor Smart Session), `paseo-graphite` and `paseo-dispatch`.

## Checklist for a new plugin

- [ ] Slug, display name, `paseo-<slug>` repo and package, manifest `id` = slug
- [ ] Icon in the family style (own accent hue): `assets/icon.svg` + 256 px `assets/icon.png`, checked at 16 to 128 px
- [ ] About: description = package.json description, website = plugin page (once listed), topics, social preview
- [ ] README in the skeleton above, with the four badges, light/dark hero, synthetic-data note, For agents, generated Other plugins block
- [ ] `OVERVIEW.md` shipped; manifest `media` cover first
- [ ] Every human action has an agent tool
- [ ] `ci.yml` + kit `publish-npm.yml` caller (or its own working trusted-publishing workflow); npm trusted publisher set
- [ ] `changes/` fragments from the first PR; first release as a beta
- [ ] Listed in the registry with categories; website field set once the page is live
- [ ] Added to `other-plugins/plugins.mjs`, kit released, every plugin's copy re-vendored and its block refreshed
- [ ] `scripts/other-plugins/` vendored, `readme:other-plugins` script, `--check` in `npm run verify`
