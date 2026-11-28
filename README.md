# Advanced Exclude

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-advanced-exclude)](https://github.com/mnaoumov/obsidian-advanced-exclude/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27advanced-exclude%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/advanced-exclude) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-advanced-exclude?label=Obsidian)](https://github.com/mnaoumov/obsidian-advanced-exclude/blob/main/manifest.json) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-advanced-exclude)

[Obsidian](https://obsidian.md/)'s `Files and links > Excluded files` setting does less than its name suggests: excluded files still sit in the Files pane, still turn up in Backlinks, still appear in search. They are de-emphasized, not excluded.

This plugin makes them behave as though they are not there, and lets you say which ones with [`gitignore`](https://git-scm.com/docs/gitignore) syntax — the pattern language you already know — kept in two places: global patterns in the plugin settings, which [`Obsidian Sync`](https://help.obsidian.md/sync) carries to every device, and local patterns in a `.obsidianignore` file for this device only. Your existing `.gitignore` and Obsidian's own setting can feed it too.

> [!WARNING]
>
> The plugin makes Obsidian behave like the ignored files do not exist. This might affect features like [`Obsidian Sync`](https://help.obsidian.md/sync), [`Obsidian Publish`](https://help.obsidian.md/publish), etc.
>
> Ensure you configured the plugin correctly to avoid data loss.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/images/screenshots/screenshot-desktop-1.png"><img src="images/screenshots/screenshot-desktop-1.png" alt="Excluded files still sit in your file explorer" width="600"></a>

<details>
<summary>More screenshots</summary>

<div>
<a href="https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/images/screenshots/screenshot-desktop-2.png"><img src="images/screenshots/screenshot-desktop-2.png" alt="One gitignore line later, they are not there at all" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/images/screenshots/screenshot-mobile-1.png"><img src="images/screenshots/screenshot-mobile-1.png" alt="Excluded files still sit in your file explorer" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-exclude/blob/HEAD/images/screenshots/screenshot-mobile-2.png"><img src="images/screenshots/screenshot-mobile-2.png" alt="One gitignore line later, they are not there at all" width="270"></a>
</div>

</details>

<!-- markdownlint-enable MD033 -->

## Demo vault

**The documentation is a demo vault.** Every feature has a note that explains what it does and why you would want it, with folders already in place to hide and un-hide.

**[Start reading here](<./demo-vault/00 Start.md>)** — it is plain markdown, so it works on `GitHub` with nothing installed.

A copy of the vault ships with every release. You can access it via any of the following:

1. Running the **`Advanced Exclude`: Open demo vault** command, on desktop. The command is not available on mobile, so use the next option there.
2. Downloading `advanced-exclude-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-advanced-exclude/releases). It unzips into a single `advanced-exclude-demo-vault-<version>` folder.
3. Browsing its source in [`demo-vault/`](./demo-vault/README.md) in this repository.

## What it does

- **Exclude with `gitignore` syntax** — a folder, an extension, a path, in two settings text areas: global patterns that sync with your vault, and local patterns kept in `.obsidianignore` for one device. A line starting with `#` is a comment, as in `.gitignore`; write `\#` for a pattern that really starts with `#`. [01 Exclude a folder](<./demo-vault/01 Exclude a folder.md>)
- **Exclude from the Files pane menu** — right-click a file, a folder or a selection and choose `Exclude`, or `Exclude everything else in this folder` to keep only those items. The line is written for you, escaped and anchored at the vault root, to the global patterns or, by a setting, to `.obsidianignore`, and applied at once. [06 Exclude from the Files pane menu](<./demo-vault/06 Exclude from the Files pane menu.md>)
- **See why a path is excluded** — right-click a file or folder and choose `Why is this excluded?`, or type a path in the settings tab's `Explain a path` box for one that is hidden. It names the line that decided the verdict, the layer it came from (the global patterns, a profile or a file it imports, `.obsidianignore`, `.gitignore`, Obsidian's `Excluded files`, `Soft patterns`, a property rule) and its line number, plus any earlier line it overrode, such as the line a `!` line brought the path back from. [07 Why is this excluded](<./demo-vault/07 Why is this excluded.md>)
- **See everything that is excluded now** — the settings tab's `What is excluded now` lists the hidden files and folders grouped by the line that hides them, with a count for each, so a line that matches far more than you meant stands out. Open a group to see some of its paths. It reads nothing until you press `Show`, so it stays cheap on a vault of 90,000 files. [07 Why is this excluded](<./demo-vault/07 Why is this excluded.md>)
- **Whitelist instead of blacklist**, including the negation trap that catches most people: once `*` ignores everything, folders must be re-included with `!*/` before any `!file` rule can reach inside them. [02 Whitelist with negation](<./demo-vault/02 Whitelist with negation.md>)
- **Catch pattern mistakes as you type** — every pattern box lists, under it, the lines that match nothing (an unclosed `[`, a lone `\` at the end, a `./` path) in red, and the lines that probably mean something else (a `\` between folders, a trailing space, a regular expression copied from Obsidian's `Excluded files`) in amber. Nothing is blocked: every line is still saved and applied. When `.obsidianignore` is edited outside Obsidian and gains an error, a notice names the line when you come back.

- **Choose where patterns come from and how hard they hide** — your `.gitignore`, Obsidian's own `Excluded files` setting, and how completely an ignored file disappears: `Full` removes it from Obsidian's index, so even a 30,000-file folder is never indexed; `Files pane` hides it from the Files pane only; `Soft` leaves it out of search, the quick switcher, link suggestions, graph, unlinked mentions and Bases, exactly where Obsidian's own `Excluded files` applies, while it stays in the Files pane and in links. The extra sources are off by default, so a fresh install changes nothing until you turn one on. [03 Exclude mode and sources](<./demo-vault/03 Exclude mode and sources.md>)
- **Pick the features the `Soft` mode reaches** — search, graph, unlinked mentions and the rest each have a toggle, so a folder can be left out of unlinked mentions only while search and graph still find it. [03 Exclude mode and sources](<./demo-vault/03 Exclude mode and sources.md>)
- **Remove soft-excluded files from the quick switcher and link suggestions** — Obsidian only ranks an excluded file lower in those two lists; two opt-in toggles take soft-excluded files out of them entirely, while they stay in the Files pane and in links. [03 Exclude mode and sources](<./demo-vault/03 Exclude mode and sources.md>)
- **Soft-exclude some files while hiding others** — the `Soft patterns` setting soft-excludes its matches in every exclude mode, so `Full` mode can hide one set of files entirely while another set (scripts full of search keywords, say) stays in the Files pane and only leaves search and the rest. [03 Exclude mode and sources](<./demo-vault/03 Exclude mode and sources.md>)
- **Exclude notes by property**, in the `Soft` mode — `visibility: gm-only` keeps a game master's notes out of search and graph without moving them. [03 Exclude mode and sources](<./demo-vault/03 Exclude mode and sources.md>)
- **Hide folders left empty by exclusion**, cascading up through parents whose whole subtree went away. Genuinely empty folders stay visible. [04 Settings](<./demo-vault/04 Settings.md>)
- **Switch between profiles** — named sets of patterns and settings that compose with `@import`, so `Focus` can import `Work` and add its own lines, with `!negation` working across them as in one `.gitignore`. `@import file:<path>` pastes a file's patterns the same way, so `@import file:.gitignore` places the vault's `.gitignore` anywhere in a profile, and on desktop an absolute path such as `@import file:C:/Users/me/AllVaultsIgnore` shares one ignore file between several vaults. The profiles sync with the vault; each device picks its own active one from the status bar. [05 Profiles](<./demo-vault/05 Profiles.md>)

## See also

[My other Obsidian resources](https://mnaoumov.dev/obsidian/)

| Plugin | Features | How `Advanced Exclude` differs |
| --- | --- | --- |
| [`Discrete`](https://community.obsidian.md/plugins/discrete) | Files pane filtering by frontmatter; comparison operators; AND/OR; show-only mode | Covers part of the same goal: property rules in the `Soft` mode only, by value; adds pattern-based index exclusion |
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

## Installation

The plugin is available in [the official Community Plugins repository](https://community.obsidian.md/plugins/advanced-exclude).

### Beta versions

To install the latest beta release of this plugin (regardless if it is available in [the official Community Plugins repository](https://community.obsidian.md) or not), follow these steps:

1. Ensure you have the [BRAT plugin](https://community.obsidian.md/plugins/obsidian42-brat) installed and enabled.
2. Click [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-advanced-exclude).
3. An Obsidian pop-up window should appear. In the window, click the `Add plugin` button once and wait a few seconds for the plugin to install.

## Debugging

By default, debug messages for this plugin (id: `advanced-exclude`) are hidden.

If you need to enable them refer to the [documentation](https://mnaoumov.dev/obsidian-lib/guides/debugging/).

## Changelog

All notable changes to this project will be documented in the [CHANGELOG](./CHANGELOG.md).

## Contributing

Contributions are welcome — see [CONTRIBUTING](./CONTRIBUTING.md) to get set up.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-advanced-exclude/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the **`Advanced Exclude`: Report a bug** command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-advanced-exclude/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
