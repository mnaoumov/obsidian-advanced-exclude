# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-advanced-exclude/issues/new/choose), not as blank issues.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-advanced-exclude/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## The documentation site is the demo vault

`https://mnaoumov.dev/obsidian-advanced-exclude/` is built from `demo-vault/` by `npm run docs:build` (`buildPluginDocsSite` from `@mnaoumov/obsidian-dev-toolkit/docs-site/plugin-docs-site`, configured in `scripts/docs-site-config.ts`), and deployed by `.github/workflows/build-pages.yml` on each release or a dispatch on `main`. A numbered vault-root note becomes `guides/<slug>/` with its number dropped (`01 Exclude a folder.md` is `guides/exclude-a-folder/`), `00 Start.md` is the home page, and other notes are pages under `vault/`. Renaming a numbered note therefore moves its URL, which the README links to. Such a rename keeps the old address alive: add it to `DOCS_SITE_REDIRECTS` in `scripts/docs-site-config.ts` (`astro.config.ts` passes it to `Astro`, which builds a page that forwards) and to `sidebarExcludedPages` beside it, or the sidebar check fails the build. Land the rename first with the README still on the old address, dispatch `build-pages.yml` on `main`, and only then move the README link, because `npm run lint:md` checks the live address. The settings tab links to the site too, never to a note's path on `main`, which a rename breaks for every installed version. The generated pages under `docs/src/content/docs/` are gitignored. `docs/local-storage.md`, `docs/sync-and-publish.md` and `docs/working-with-other-plugins.md` sit outside `docs/src` and are not on the site.

## Overview

Obsidian plugin that enhances Obsidian's `Files and links > Excluded files` setting with full `gitignore` syntax. Ignored files become invisible to Obsidian (Files pane, Backlinks, etc.), not just dimmed.

Built on `@mnaoumov/obsidian-lib` with tooling from `@mnaoumov/obsidian-dev-toolkit`, `@mnaoumov/typescript-dev-toolkit` and `@mnaoumov/typescript-test-toolkit`. Patches Obsidian's `FileSystemAdapter` / `CapacitorAdapter` and `FileExplorerView` to filter ignored paths at the source.

## Topic Files: Read One Before the Work It Names

This file holds only what every edit here needs. The rest is in `docs/agents/`, which the documentation site does not include. When a line below matches your work, read its file before you start:

1. **`src/patterns/`: pattern matching, `.obsidianignore`, the verdict cache, or the findings under a pattern box**: [patterns.md](docs/agents/patterns.md)
2. **`src/profiles/`, or an `@import`**: [profiles.md](docs/agents/profiles.md)
3. **`src/index-projection/` or `src/bulk-index-update/`: hiding or showing files, enabling, disabling, or a restore**: [index-projection.md](docs/agents/index-projection.md)
4. **`src/soft-exclude/`, the `Soft` mode, soft patterns, or property rules**: [soft-exclude.md](docs/agents/soft-exclude.md)
5. **`src/explain/`, or `What is excluded now`**: [explain.md](docs/agents/explain.md)
6. **`src/files-pane/`, or the `FilesPane` mode**: [files-pane.md](docs/agents/files-pane.md)
7. **`src/patches/`**: [patches.md](docs/agents/patches.md)
8. **Something slow, a loop over the whole vault, IndexedDB, app start, or a suite of `src/scale/`**: [performance.md](docs/agents/performance.md)
9. **`src/publish-compatibility-warning-component.ts`, or Obsidian Publish**: [publish-warning.md](docs/agents/publish-warning.md)
10. **A `data.json` that is emptied or reset**: [settings-persistence.md](docs/agents/settings-persistence.md)

**New text goes into a topic file, never here.** A new topic gets a line above in the same commit. AI coding tools load this whole file into every session, so it stays under 40000 characters.

## Commands

| Task              | Command                    |
|-------------------|----------------------------|
| TypeScript check  | `npm run build:compile`    |
| Build             | `npm run build`            |
| Dev (watch)       | `npm run dev`              |
| Lint              | `npm run lint`             |
| Lint (fix)        | `npm run lint:fix`         |
| Format            | `npm run format`           |
| Format (check)    | `npm run format:check`     |
| Spellcheck        | `npm run spellcheck`       |
| Markdown lint     | `npm run lint:md`          |
| Markdown lint fix | `npm run lint:md:fix`      |
| Unit tests        | `npm test`                 |
| Coverage          | `npm run test:coverage`    |
| Integration tests | `npm run test:integration` |
| Demo films        | `npm run capture:films`    |
| Docs site build   | `npm run docs:build`       |
| Branch gate       | `npm run gate`             |
| Commit (wizard)   | `npm run commit`           |

## Architecture

- **Root config files** are thin re-exports — actual logic lives in `scripts/`:
  - `eslint.config.mts` → `scripts/eslint-config.ts`
  - `commitlint.config.ts` → `scripts/commitlint-config.ts`
  - `vitest.config.ts` → `scripts/vitest-config.ts`
  - `.markdownlint-cli2.mjs` → `scripts/markdownlint-cli2-config.ts`
  - `.nano-staged.mjs` → `scripts/nano-staged-config.ts`
- **`scripts/`** — all `npm` script entry points (`node scripts/<name>.ts`)
- **`src/`** — plugin source:
  - `main.ts` — Obsidian entry point (default export of `Plugin`)
  - `plugin.ts` — `Plugin` class, wires up child components. Obsidian registers an instance before it awaits `load()`, so an update or a quick disable/enable can unload it mid-`onloadImpl`; `@mnaoumov/obsidian-lib` 11 makes that load end quietly instead of reporting `Plugin failure`. Guard: `src/plugin-reload-race.desktop.integration.test.ts`, red on `obsidian-lib` 10.5
  - `data-adapter-safe.ts` — read/write/stat wrappers that survive missing files; `readImportedFile` reads an `@import file:` path, a vault path through the adapter or an absolute one through the desktop adapter's `fsPromises`
  - `indexed-database-utils.ts` — legacy IndexedDB request → promise helper
  - `local-record-store.ts` — LocalDataStore import marker and serialized operations, scoped by app id/plugin id/schema. Web Locks order accepted writes across plugin instances; close drains accepted operations before closing, including pending opens. `legacy-database.ts` reads old databases without deleting them. See `docs/local-storage.md`.
  - `constants.ts` — shared constants (`.gitignore` / `.obsidianignore` names, root path)
  - `publish-compatibility-warning-component.ts` — warns when Obsidian Publish is on while `excludeMode === Full`
  - `settings/` — the settings model, component and tab:
    - `plugin-settings*.ts` — settings model, component, settings tab. `PluginSettingsComponent.settings` is the base layer the tab edits; every runtime decision reads `effectiveSettings` (base overlaid by the active profile, memoized on the input references, so replace `profiles` with a new array rather than mutating it)
  - `patterns/` — the global and local ignore patterns, and checking them as you type: [patterns.md](docs/agents/patterns.md)
  - `profiles/` — profiles, their editor, switcher and commands: [profiles.md](docs/agents/profiles.md)
  - `index-projection/` — the in-memory model and its projection onto Obsidian's index: [index-projection.md](docs/agents/index-projection.md)
  - `bulk-index-update/` — what `IndexProjectionComponent.beginBulkIndexUpdate` suspends during a bulk re-add, and its guards: [index-projection.md](docs/agents/index-projection.md)
  - `soft-exclude/` — the `Soft` exclude mode, which hides nothing from the index or the explorer: [soft-exclude.md](docs/agents/soft-exclude.md)
  - `explain/` — why a path has its verdict: [explain.md](docs/agents/explain.md)
  - `files-pane/` — the Files pane, in `FilesPane` mode and on a new explorer, and its menu: [files-pane.md](docs/agents/files-pane.md)
  - `scale/` — the scale and performance suites: [performance.md](docs/agents/performance.md)
  - `patches/` — monkey-patches on Obsidian internals: [patches.md](docs/agents/patches.md)
- **Test files** live next to the source: `alpha.ts` → `alpha.test.ts`. Integration tests are named by the `vitest` project that runs them: `.desktop.` / `.android.` / `.cross-platform.` / `.no-app.` / `.desktop-performance.` / `.demo-vault.` / `.desktop-capture.` / `.android-capture.` + `.integration.test.ts`.
- **`main` field** points to `src/main.ts` (Obsidian plugin source entry — built artifact is `dist/build/main.js`, not published to `npm`).

## Conventions

- **Mocking**: prefer `strictProxy<T>({...})` / `StrictProxyPartial<T>` from `@mnaoumov/typescript-test-toolkit/strict-proxy` over `as unknown as T` and over `Record<string, unknown>` mock interfaces. Strict proxies throw on uninitialized property access, so mistakes surface in the failing test instead of silently passing.
- **Constructor params**: components take a single `{...}Params` object. When mocking a component constructor in tests, type the params with the real exported `...ConstructorParams` interface — export the interface from the source file if needed.
- **Time zones in unit tests**: `vi.stubEnv('TZ', ...)` does nothing in the `vmThreads` pool, and `vi.unstubAllEnvs()` does not bring the old zone back. A test file that sets it goes into `globalStubTestFiles` in `scripts/vitest-config.ts`, which gives it a process of its own. Pin a zone other than UTC, because hosted CI runners are in UTC, where a missing conversion changes nothing.
- **v8 ignore**: only block form (`/* v8 ignore start -- reason. */` … `/* v8 ignore stop */`) is honored. Single-line `/* v8 ignore next */` does not work.
- **Commit messages**: Conventional Commits. Use `npm run commit` (czg) for the interactive wizard.
