# Settings

Open **Settings -> Community plugins -> `Advanced Exclude`** to configure the plugin. Each option below lists the setting key stored in the plugin's `data.json`.

## Ignore patterns

- `ignorePatterns`
  - the list of [`gitignore`](https://git-scm.com/docs/gitignore) patterns that decide which files and folders are ignored on every device, one per line. This is the **Global patterns** text area used in [01 Exclude a folder](<./01 Exclude a folder.md>) and [02 Whitelist with negation](<./02 Whitelist with negation.md>). Stored here, it syncs with [Obsidian Sync](https://help.obsidian.md/sync) like every other setting.
- The **Local patterns** text area has no key here: it edits the `.obsidianignore` file at the vault root, which applies after the global patterns on this device only. See [03 Exclude mode and sources](<./03 Exclude mode and sources.md>).
- `excludeMenuLayer`
  - where the Files pane menu's **Exclude** items write their lines: `Global` (the default) for `ignorePatterns`, `Local` for `.obsidianignore`. This is the **Files pane menu writes to** dropdown. See [06 Exclude from the Files pane menu](<./06 Exclude from the Files pane menu.md>).

A line starting with `#` is a comment, as in `.gitignore`; write `\#` for a pattern that really starts with `#`.

Every pattern box checks its lines as you type, and lists under it the lines that match nothing (an unclosed `[`, a lone `\` at the end, a `./` path) in red, and the lines that probably mean something else (a `\` between folders, a trailing space, a regular expression copied from Obsidian's **Excluded files**) in amber. Nothing is blocked: every line is still saved and applied. When `.obsidianignore` is edited outside Obsidian and gains an error, a notice names the line when you come back.

## Sources

- `shouldIncludeGitIgnorePatterns`
  - when on, also honor patterns from a `.gitignore` file in the vault. Off by default, so a fresh install never applies your vault's `.gitignore` until you ask it to.
- `shouldIgnoreExcludedFiles`
  - when on, also ignore files matched by Obsidian's core **Files and links > Excluded files** setting.

## Scope

- `excludeMode`
  - how far the exclusion reaches: `Full` hides ignored files from the whole app (Files pane, Backlinks, Graph, search, ...), `FilesPane` hides them from the Files pane only, and `Soft` leaves them out of what Obsidian's own **Excluded files** setting does (search, quick switcher, link suggestions, Graph, unlinked mentions, Bases). See [03 Exclude mode and sources](<./03 Exclude mode and sources.md>).
- `propertyRules`
  - notes to exclude by their properties, one rule per line: `key: value`, `key` alone for any value, or a date comparison such as `endDate < today`. Applies in the `Soft` mode only. See [03 Exclude mode and sources](<./03 Exclude mode and sources.md>).
- `shouldSoftExcludeFromSearch`, `shouldSoftExcludeFromGraph`, `shouldSoftExcludeFromUnlinkedMentions`, `shouldSoftExcludeFromOtherFeatures`
  - which features the `Soft` mode leaves ignored files out of: the search view, the graph and local graph, unlinked mentions, and everything else Obsidian's **Excluded files** covers. All on by default. See [03 Exclude mode and sources](<./03 Exclude mode and sources.md>).
- `shouldRemoveFromQuickSwitcher`, `shouldRemoveFromLinkSuggestions`
  - when on, soft-excluded files are taken out of the quick switcher, or out of the editor's link suggestions, instead of being ranked lower there as Obsidian ranks its own **Excluded files**. Both off by default. See [03 Exclude mode and sources](<./03 Exclude mode and sources.md>).
- `shouldHideEmptyFolders`
  - when on, also hide folders left empty because every file inside them is excluded. This cascades to parent folders: when a folder and all of its subfolders become empty, the whole chain is hidden. Genuinely empty folders (with no files at all) stay visible.

## Profiles

- `profiles`
  - the named profiles, each with its own patterns and the settings it overrides; a setting it leaves out is inherited from the ones above. See [05 Profiles](<./05 Profiles.md>). Which profile is active is kept per device, outside `data.json`.
