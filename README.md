# Advanced Exclude

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-advanced-exclude)](https://github.com/mnaoumov/obsidian-advanced-exclude/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27advanced-exclude%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/advanced-exclude) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-advanced-exclude?label=Obsidian)](https://github.com/mnaoumov/obsidian-advanced-exclude/blob/main/manifest.json) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-advanced-exclude)

Hides the files you choose everywhere in the app, picked with `gitignore` patterns, where the built-in `Excluded files` setting only dims them.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/images/films/exclude-folder.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/mnaoumov/obsidian-advanced-exclude/HEAD/images/films/exclude-folder.png"><img src="images/films/exclude-folder.gif" alt="A folder is right-clicked in the Files pane and excluded, and it leaves the Files pane and the quick switcher, until the patterns are cleared and it comes back" width="600"></picture></a>

<!-- markdownlint-enable MD033 -->

- Excluded files leave the Files pane, Backlinks, search and graph, as if they were not in the vault.
- Patterns in `gitignore` syntax: global ones that sync, and local ones in `.obsidianignore` for one device.
- One right-click excludes a file or folder, and another says which line excluded it.
- Three modes, from removing files from Obsidian's index to leaving them out of search only.

## Quick start

1. Install the plugin from [the official Community Plugins repository](https://community.obsidian.md/plugins/advanced-exclude) and enable it.
2. Right-click a folder in the Files pane and choose `Exclude`, or type a pattern such as `Archive/` into the plugin's `Global patterns` setting.

The documentation is an interactive demo vault, with folders already in place to hide and un-hide. You can open it by:

1. [Browsing it online](https://mnaoumov.dev/obsidian-advanced-exclude/), with nothing installed.
2. Running the `Advanced Exclude: Open demo vault` command, on desktop.
3. Downloading `advanced-exclude-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-advanced-exclude/releases).

> [!WARNING]
>
> The plugin makes Obsidian behave like the ignored files do not exist. This might affect features like [`Obsidian Sync`](https://help.obsidian.md/sync), [`Obsidian Publish`](https://help.obsidian.md/publish), etc. See [Sync and Publish](https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/docs/sync-and-publish.md) before you exclude anything in a synced or published vault.

## Feature tour

### Exclude with `gitignore` syntax

Name a folder, an extension or a path in the plugin's settings, and Obsidian stops seeing it: the Files pane, Backlinks and search all leave it out. Global patterns sync with your vault, local patterns in `.obsidianignore` stay on one device, and your `.gitignore` and Obsidian's own `Excluded files` can feed them too.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/images/screenshots/screenshot-desktop-2.png"><img src="images/screenshots/screenshot-desktop-2.png" alt="One gitignore line later, the archive folder is not in the Files pane at all" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Exclude a folder](https://mnaoumov.dev/obsidian-advanced-exclude/guides/exclude-a-folder/)

### Allowlist instead of denylist

Ignore everything with `*` and bring back only what you want with `!` lines. Folders must be re-included with `!*/` before any `!file` rule can reach inside them, which is the trap that catches most people, and the guide walks through it.

More: [Allowlist with negation](https://mnaoumov.dev/obsidian-advanced-exclude/guides/allowlist-with-negation/)

### Choose how hard a file hides

`Full` removes ignored files from Obsidian's index, so even a 30,000-file folder is never indexed. `Files pane` hides them from the Files pane only. `Soft` leaves them out of search, the quick switcher, link suggestions, graph and Bases, with a toggle per feature, and can also exclude notes by their properties (the YAML frontmatter at the top of the note), such as `visibility: gm-only`, or by a date that has passed, such as `endDate < today`.

More: [Exclude mode and sources](https://mnaoumov.dev/obsidian-advanced-exclude/guides/exclude-mode-and-sources/)

### Exclude and explain from the Files pane

Right-click a file, a folder or a selection and choose `Exclude`, or `Exclude everything else in this folder`, and the line is written for you and applied at once. `Why is this excluded?` names the line, the layer and the line number that decided a path, and `What is excluded now` lists every hidden path grouped by its line.

More: [Exclude from the Files pane menu](https://mnaoumov.dev/obsidian-advanced-exclude/guides/exclude-from-the-files-pane-menu/)

### Profiles

Named sets of patterns and settings, composed with `@import`, so `Focus` can import `Work` and add its own lines. `@import file:<path>` pastes a file's patterns, even one outside the vault on desktop, and each device picks its own active profile from the status bar.

More: [Profiles](https://mnaoumov.dev/obsidian-advanced-exclude/guides/profiles/)

## Documentation

- [Documentation](https://mnaoumov.dev/obsidian-advanced-exclude/): the demo vault as a website, one guide per feature.
- [Settings](https://mnaoumov.dev/obsidian-advanced-exclude/guides/settings/): every option, how patterns are checked as you type, and comments in patterns.
- [Why is this excluded](https://mnaoumov.dev/obsidian-advanced-exclude/guides/why-is-this-excluded/): explain a path, and list what is excluded now.
- [Sync and Publish](https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/docs/sync-and-publish.md): what excluding does to `Obsidian Sync` and `Obsidian Publish`, and which mode is safe with each.
- [Working with other plugins](https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/docs/working-with-other-plugins.md): how the exclusion reaches other plugins.
- [Local storage](https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/docs/local-storage.md): what the plugin keeps on each device.
- [Debugging](https://mnaoumov.dev/obsidian-lib/guides/debugging/): debug messages for this plugin (id: `advanced-exclude`) are hidden by default.
- [Changelog](https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/CHANGELOG.md)
- [Contributing](https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/CONTRIBUTING.md)
- [Beta versions](https://github.com/mnaoumov/obsidian-advanced-exclude/releases): install the latest beta with [BRAT](https://community.obsidian.md/plugins/obsidian42-brat), by clicking [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-advanced-exclude).

## See also

[My other Obsidian resources](https://mnaoumov.dev/obsidian/)

| Plugin | Features | How `Advanced Exclude` differs |
| --- | --- | --- |
| [`Alias Quick Switcher`](https://community.obsidian.md/plugins/alias-quick-switcher) | Its own quick switcher; default filters that hide notes by a property there, until a query names that property | The `Soft` mode hides such notes from Obsidian's own search, graph and quick switcher instead, whatever the query, and does not reach that switcher |
| [`Discrete`](https://community.obsidian.md/plugins/discrete) | Files pane filtering by properties; comparison operators; AND/OR; show-only mode | Covers part of the same goal: property rules in the `Soft` mode only, by value or by date, without AND/OR; adds pattern-based index exclusion |
| [`Explorer Hider`](https://community.obsidian.md/plugins/explorer-hider) | Explorer and bookmark hiding through CSS; context-menu selection | Broader exclusion: index filtering rather than CSS alone |
| [`File Explorer++`](https://community.obsidian.md/plugins/file-explorer-plus) | Explorer hiding and pinning; wildcard and regex filters | Broader exclusion: can remove files from the index; no pinning |
| [`File Hider`](https://community.obsidian.md/plugins/OA-file-hider) | Explorer context-menu hiding; visibility toggle command | Broader exclusion: pattern-based index filtering |
| [`File Ignore`](https://community.obsidian.md/plugins/file-ignore) | Leading-dot renames; exclusion travels with the file | Same exclusion goal; keeps file names unchanged |
| [`Graph Exclusions`](https://community.obsidian.md/plugins/graph-exclusions) | Graph-only exclusion rules by path, file name or tag; a toggle per rule | Broader exclusion: graph among other features; no tag rules or per-rule toggles |
| [`Hide Excluded Files MORE`](https://community.obsidian.md/plugins/hide-excluded-files-more) | Removes native Excluded files from the quick switcher and link suggestions | Same goal for this plugin's own patterns: the `Full` mode, or the `Soft` mode with its `remove from` toggles; Obsidian's own `Excluded files` keep their lower rank |
| [`Hide Folders`](https://community.obsidian.md/plugins/hide-folders) | Explorer visibility toggle by folder name | Broader exclusion: patterns across paths; index exclusion as well |
| [`Hide Folders and Files`](https://community.obsidian.md/plugins/hide-folders-and-files) | Explorer hiding by exact name, prefix or suffix; ribbon toggle; optional native Excluded files entries | Broader exclusion: `gitignore` patterns; index exclusion; no ribbon toggle |
| [`Ignore`](https://community.obsidian.md/plugins/ignore) | `.obsidianignore`; native Excluded files list | Same exclusion goal; removes files from the index too; synced patterns, profiles, validation |
| [`Ignore Filters Boost`](https://community.obsidian.md/plugins/ignore-filters-boost) | Explorer actions editing native Excluded files; exclude-all-except-one | Broader exclusion: pattern rules rather than editing the native list |
| [`Shadow Tree`](https://community.obsidian.md/plugins/shadow-tree) | Explorer-only filtering; folder pins; optional Sync exclusion | Broader exclusion: can remove files from the index; no folder pinning |
| [`Sieve`](https://community.obsidian.md/plugins/sieve) | Scan-time exclusion; Syncthing-style first-match rules; vault display name | Same exclusion goal; uses `gitignore` syntax; no vault renaming |
| [`Toggle Excluded Folders`](https://community.obsidian.md/plugins/toggle-excluded-folders) | One-click toggle of native Excluded files | Broader exclusion: maintained patterns and profiles; index filtering |

Last searched for similar plugins on 2026-11-23.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-advanced-exclude/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the `Advanced Exclude: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in. `Advanced Exclude: Request a feature` opens the feature request form with the plugin version filled in, and `Advanced Exclude: Start a discussion` opens a new question in the repository's Discussions.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-advanced-exclude/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
