# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An Obsidian plugin ("Bullet-base", id `bullet-base`) that turns the selected lines of a note into
an entry in a [base](https://help.obsidian.md/bases) — a note in the base's folder carrying the
properties its filters require. TypeScript, bundled with esbuild, no runtime dependencies beyond
the Obsidian API. Sibling project to `../Bullet-time`, which it borrows its toolchain from.

Not yet in the community plugin directory, but written to the same bar: run the
`obsidian-compliance` skill on pending changes before committing.

## Commands

```bash
npm run dev      # esbuild watch mode → rebuilds main.js on save
npm run build    # tsc -noEmit typecheck, then minified production build
npm test         # bundles test/harness.ts → test/harness.cjs, then runs it under node
npm run deploy   # build + copy main.js/manifest.json/styles.css into $BULLETBASE_VAULT/.obsidian/plugins/bullet-base/
```

There is no test framework: `test/harness.ts` is a single file of assertion blocks using a local
`check()` helper, exiting non-zero on any failure. There is no way to run one test in isolation —
the whole harness runs in well under a second. Add new cases as another block in that file.

`main.js` (bundle) and `test/harness.cjs` (bundled tests) are **committed build artifacts** — they
will show up as diffs after building. That's expected; keep them in sync with `src/` when committing.

## Architecture

Obsidian is only touched at the edges, which is what makes the headless harness possible. Never
import `obsidian` in `types.ts`, `baseparse.ts`, `selection.ts` or `entry.ts`.

```
pasted link ──basefiles.ts──▶ TFile + parseYaml ──baseparse.ts──▶ BaseSpec (views)
                                                                  EntrySpec (folder, props, tags, unsupported)
editor selection ──create.ts:selectedLines──▶ text ──selection.ts──▶ { title, body, prefix }
                                                                        │
                                              entry.ts ───────────────▶ │ note text
                                              create.ts ──────────────▶ vault.create + rewrite of the source lines
```

- **`types.ts`** — shared interfaces plus `DEFAULT_SETTINGS`. Obsidian-free.
- **`baseparse.ts`** — a parsed `.base` object (YAML already parsed by the caller) → the view list,
  and the folder/properties an entry needs for a given view. Obsidian-free, which is why the caller
  does the `parseYaml`.
- **`selection.ts`** — selected text → note name + body + the prefix reused for the replacement link.
- **`entry.ts`** — derived properties → frontmatter. Writes YAML by hand (a handful of scalar and
  list shapes) rather than importing `stringifyYaml`, to keep the tested core Obsidian-free.
- **`basefiles.ts`** — lists `.base` files, resolves whatever was pasted into the prompt, reads YAML.
- **`create.ts`** — expands the selection to whole lines, creates folders/notes, rewrites the source.
- **`modal.ts`** — the prompt (base input with suggestions, view dropdown, live preview).
- **`main.ts`** — plugin shell: two editor commands and the settings tab.

### Filter derivation (the domain logic)

Only `and` branches are walked — an `or`/`not` branch has no single set of values that satisfies it,
so those are reported in the prompt as *not auto-filled* instead of being guessed. Supported
statements are `file.inFolder`, `file.hasTag`, `==`, `!=` against a boolean, and `.isEmpty()`;
property references may be `Prio`, `note.Prio` or `note["Read Date"]`. A `!=` against a non-boolean
needs no property at all (absence satisfies it), so nothing is written for it.

Base-level filters are applied first, then the selected view's — a view filter is more specific, so
it overwrites a base filter for the same key while keeping its position in the preview.

### Testing without Obsidian

`test/harness.ts` bundles with `alias: { obsidian: "./test/obsidian-stub.ts" }` (see
`esbuild.config.mjs`), so `create.ts` and `basefiles.ts` — which need `normalizePath` at runtime —
can be exercised against the `FakeEditor`/`FakeVault`/`fakeApp` in `test/fakes.ts`. Not covered:
`readBase` (real YAML), `modal.ts`, `settings.ts` and `main.ts`; changes there need a manual pass
in the vault.

## Releasing

Pushing a git tag triggers `.github/workflows/release.yml`: test + build, then a **draft** GitHub
release with `main.js`, `manifest.json`, `styles.css`. Version lives in three places that must
agree: `package.json`, `manifest.json`, and `versions.json` (maps plugin version → `minAppVersion`).
`minAppVersion` is 1.9.0 — the release that introduced Bases.
