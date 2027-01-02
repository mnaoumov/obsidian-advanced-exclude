# Exclude mode and sources

Beyond the ignore patterns from [01 Exclude a folder](<./01 Exclude a folder.md>) and [02 Allowlist with negation](<./02 Allowlist with negation.md>), `Advanced Exclude` has four more settings that change *how far* the exclusion reaches and *which sources* feed the ignore list, and a second place to keep patterns, for one device only. All of them live in **Settings -> Community plugins -> `Advanced Exclude`**; each key is documented in [04 Settings](<./04 Settings.md>).

## Exclude mode

The **Exclude mode** dropdown controls how aggressively ignored files are hidden:

- **Full** (default) - excludes files from the entire Obsidian app: the Files pane, Backlinks, Graph, search, quick switcher, everything. This is what [01 Exclude a folder](<./01 Exclude a folder.md>) demonstrates.
- **Files pane**
  - excludes files from the **Files pane only**. They stay reachable from Backlinks, Graph, and search.
- **Soft**
  - works like Obsidian's own **Files and links > Excluded files**: ignored files stay in the Files pane, Backlinks and links, and are left out of search, the quick switcher, link suggestions, Graph, unlinked mentions and Bases. Nothing is removed from Obsidian's index, so this mode is safe with [Obsidian Sync](https://help.obsidian.md/sync) and [Obsidian Publish](https://help.obsidian.md/publish). It is also the only mode where **Exclude notes by property** (below) applies.

Try it: with `Archive/` still ignored, switch the mode to **Files pane**. The `Archive/` folder stays hidden in the Files pane, but a search for `Draft` finds the note again. Switch to **Soft**: the folder is back in the Files pane, and a search for `Draft` finds nothing. Switch back to **Full** to hide it everywhere.

```codescript-toolkit-button
---
caption: Ignore the Archive folder (if you have not already)
---
await require('/demoSetup.ts').excludeArchiveFolder(app);
```

```codescript-toolkit-button
---
caption: Exclude mode - Files pane only
---
await require('/demoSetup.ts').changeSettings(app, { excludeMode: 'FilesPane' });
```

```codescript-toolkit-button
---
caption: Exclude mode - Full (the default)
---
await require('/demoSetup.ts').changeSettings(app, { excludeMode: 'Full' });
```

```codescript-toolkit-button
---
caption: Exclude mode - Soft, like Obsidian's Excluded files
---
await require('/demoSetup.ts').changeSettings(app, { excludeMode: 'Soft' });
```

Manual equivalent: pick from the **Exclude mode** dropdown. Search for `Draft` after each one - it is found under **Files pane** and not under **Full** or **Soft**.

## Exclude notes by property

**Exclude notes by property** leaves out notes by their properties instead of their paths, one rule per line:

- `key: value` matches a note whose property `key` has that value, or has it as one item of a list.
- `key` alone matches a note whose property `key` has any value.
- `key < today` matches a note whose property `key` holds a date that has passed. See [Exclude notes whose date has passed](#exclude-notes-whose-date-has-passed).
- Names and values ignore case, and a line starting with `#` is a comment.

It applies in the **Soft** mode only: the other modes hide a file before Obsidian has read its properties. [Shared/Spoilers](<./Shared/Spoilers.md>) carries `visibility: gm-only`, the kind of note a game master keeps out of search while preparing a session.

```codescript-toolkit-button
---
caption: Soft mode, and exclude notes with visibility gm-only
---
await require('/demoSetup.ts').changeSettings(app, { excludeMode: 'Soft', propertyRules: 'visibility: gm-only' });
```

```codescript-toolkit-button
---
caption: Clear the property rules
---
await require('/demoSetup.ts').changeSettings(app, { propertyRules: '' });
```

Manual equivalent: pick **Soft** in the **Exclude mode** dropdown and type `visibility: gm-only` into **Exclude notes by property**. A search for `dragon` then finds nothing, while [Shared/Spoilers](<./Shared/Spoilers.md>) still shows in the Files pane.

### Exclude notes whose date has passed

A contract that ended, a passport you renewed, a project that is over: such notes can leave search on the day after their date, without being moved to an archive folder. Compare the property with a date:

- `endDate < today` matches a date before today. The day itself does not count as passed yet; `endDate <= today` includes it.
- `>` and `>=` match the other way, so `startDate > today` leaves out what has not started.
- `endDate < 2026-01-31` compares with a written date, always as year, month, day.

Only the day counts: a date with a time is taken as its day, and `today` is the day on your device. A time with a zone, such as `2026-01-31T23:00+02:00`, is moved to your device's time zone first. A list matches when any of its dates does, and a value that is not a date never matches. After midnight the next search already uses the new day.

A line that looks like a comparison but holds no valid date, such as `endDate < tomorrow`, gets a warning under the box. A property whose own name reads like a comparison is still reachable: end the line with a colon, as in `endDate < today:`.

[Shared/Office lease](<./Shared/Office lease.md>) ended in 2024, and [Shared/Warehouse lease](<./Shared/Warehouse lease.md>) runs until 2099.

```codescript-toolkit-button
---
caption: Soft mode, and exclude notes whose endDate has passed
---
await require('/demoSetup.ts').changeSettings(app, { excludeMode: 'Soft', propertyRules: 'endDate < today' });
```

```codescript-toolkit-button
---
caption: Clear the date rule and go back to the Full mode
---
await require('/demoSetup.ts').changeSettings(app, { excludeMode: 'Full', propertyRules: '' });
```

Manual equivalent: pick **Soft** in the **Exclude mode** dropdown and type `endDate < today` into **Exclude notes by property**. A search for `harbor` then finds the warehouse lease and not the office one.

## Choose the features the Soft mode reaches

In the **Soft** mode, four toggles, all on by default, choose which features leave ignored files out:

- **Soft: exclude from search**: the search view.
- **Soft: exclude from graph**: the graph and the local graph.
- **Soft: exclude from unlinked mentions**: unlinked mentions in the Backlinks and Outgoing links panes, and in backlinks shown in a note.
- **Soft: exclude from other features**: everything else Obsidian's own **Excluded files** covers. That is the quick switcher, link suggestions, Bases, the tag pane, the property type list and embedded search queries.

Turn off all but **unlinked mentions** to keep a folder of reference notes from cluttering every note's unlinked mentions, while search, graph and the quick switcher still find it. Obsidian's own **Excluded files** still apply everywhere.

```codescript-toolkit-button
---
caption: Soft mode, Archive left out of unlinked mentions only
---
await require('/demoSetup.ts').changeSettings(app, {
  excludeMode: 'Soft',
  shouldSoftExcludeFromGraph: false,
  shouldSoftExcludeFromOtherFeatures: false,
  shouldSoftExcludeFromSearch: false,
  shouldSoftExcludeFromUnlinkedMentions: true
});
```

```codescript-toolkit-button
---
caption: Turn every Soft feature back on
---
await require('/demoSetup.ts').changeSettings(app, {
  shouldSoftExcludeFromGraph: true,
  shouldSoftExcludeFromOtherFeatures: true,
  shouldSoftExcludeFromSearch: true,
  shouldSoftExcludeFromUnlinkedMentions: true
});
```

Manual equivalent: pick **Soft** in the **Exclude mode** dropdown, then turn off every **Soft: exclude from ...** toggle except **unlinked mentions**. A search for `Draft` then finds the archived note again.

## Remove soft-excluded files from the quick switcher and link suggestions

In the quick switcher and in link suggestions, Obsidian does not leave an excluded file out: it ranks it lower, under every file that matches as well. The **Soft** mode does the same. Two toggles, off by default, take soft-excluded files out of those two lists entirely:

- **Soft: remove from the quick switcher**
- **Soft: remove from link suggestions**: the suggestions the editor offers after `[[`.

The files stay in the Files pane and in links either way. The toggles act on what this plugin soft-excludes, so they need **Soft: exclude from other features** on, and Obsidian's own **Excluded files** keep their lower rank.

```codescript-toolkit-button
---
caption: Soft mode, Archive removed from the quick switcher and link suggestions
---
await require('/demoSetup.ts').changeSettings(app, {
  excludeMode: 'Soft',
  shouldRemoveFromLinkSuggestions: true,
  shouldRemoveFromQuickSwitcher: true,
  shouldSoftExcludeFromOtherFeatures: true
});
```

```codescript-toolkit-button
---
caption: Only rank them lower again (the default)
---
await require('/demoSetup.ts').changeSettings(app, { shouldRemoveFromLinkSuggestions: false, shouldRemoveFromQuickSwitcher: false });
```

Manual equivalent: pick **Soft** in the **Exclude mode** dropdown and turn on both **Soft: remove from ...** toggles. Open the quick switcher and type `Draft`: the archived note is no longer offered. Type `[[Draft` in a note: it is not suggested either. Turn the toggles off, and both lists offer it again, at the bottom.

## Soft-exclude some files in any mode

The exclude mode covers every pattern at once. To hide some files entirely and only keep others out of search, put the second set in **Soft patterns**. They soft-exclude their matches in every mode, by the same **Soft: exclude from ...** toggles, while the other patterns keep the mode you picked. In the **Soft** mode they simply add to the other patterns.

```codescript-toolkit-button
---
caption: Full mode, and soft-exclude Shared/Spoilers.md
---
await require('/demoSetup.ts').changeSettings(app, { excludeMode: 'Full', softIgnorePatterns: 'Shared/Spoilers.md' });
```

```codescript-toolkit-button
---
caption: Clear the soft patterns
---
await require('/demoSetup.ts').changeSettings(app, { softIgnorePatterns: '' });
```

Manual equivalent: pick **Full** in the **Exclude mode** dropdown and type `Shared/Spoilers.md` into **Soft patterns**. [Shared/Spoilers](<./Shared/Spoilers.md>) stays in the Files pane, a search for `dragon` finds nothing, and `Archive/` is still hidden everywhere.

## Reuse Obsidian's excluded files

**Ignore excluded files** (a toggle) pulls in whatever you have configured under Obsidian's core **Files and links > Excluded files** setting and treats those entries as ignore patterns too. The **Go to settings** button next to it jumps straight to that core setting. Turn it on if you want your existing excluded-files list to get the full `Advanced Exclude` treatment.

## Reuse `.gitignore`

**Include `.gitignore` patterns** (a toggle, off by default) also honors any `.gitignore` file in your vault. If your vault is a `git` repository, the files `git` already ignores get hidden from Obsidian too - no need to restate them in the plugin. It starts off because a vault that happens to be a `git` repository should not change how it looks the moment the plugin is installed - turn it on when you want that.

```codescript-toolkit-button
---
caption: Turn both source toggles on
---
await require('/demoSetup.ts').changeSettings(app, { shouldIgnoreExcludedFiles: true, shouldIncludeGitIgnorePatterns: true });
```

```codescript-toolkit-button
---
caption: Restore the defaults for both
---
await require('/demoSetup.ts').changeSettings(app, { shouldIgnoreExcludedFiles: false, shouldIncludeGitIgnorePatterns: false });
```

Manual equivalent: toggle **Ignore excluded files** and **Include `.gitignore` patterns** above.

## Global and local patterns

The settings tab has two pattern sections, and both always apply, global first:

1. **Global patterns** are stored in the plugin's `data.json`, so [Obsidian Sync](https://help.obsidian.md/sync) carries them to your other devices. Put here what every device should hide.
2. **Local patterns** are the `.obsidianignore` file at the vault root, which the text area edits directly. Obsidian Sync never carries a file whose name starts with a dot, so these apply only on the device that has the file. Other sync tools, such as `git` or Syncthing, may carry it. A `!negation` here can re-include what a global pattern hid, on this device only.

The file is not created until you first type in the **Local patterns** text area, and then it starts with a few `#` comment lines saying what it is for. You can also edit it in any text editor: the plugin reads it again when you come back to Obsidian, and on desktop as soon as it changes. It keeps the line endings the file already uses.

A `.obsidianignore` from an earlier version keeps working as it is.
