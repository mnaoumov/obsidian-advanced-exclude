# Exclude a folder

The simplest use of `Advanced Exclude`: hide an entire folder and everything under it. This vault ships an `Archive/` folder with two notes - [Archive/Old note](<./Archive/Old note.md>) and [Archive/Draft](<./Archive/Draft.md>) - as the exclusion target.

## Before you start

1. In the Files pane, confirm you can see the `Archive/` folder with its two notes.
2. Open [Shared/Topic](<./Shared/Topic.md>) and show its **Backlinks** pane (right-click the tab -> **Backlinks for the current file**). Note the backlink from `Old note`.

## Exclude it

```codescript-toolkit-button
---
caption: Ignore the Archive folder
---
await require('/demoSetup.ts').excludeArchiveFolder(app);
```

Manual equivalent:

1. Open **Settings -> Community plugins -> `Advanced Exclude`**.
2. In the **Global patterns** text area, add a line:

   ```gitignore
   Archive/
   ```

3. Click **Apply** (or close Settings - patterns are applied on close too).

To bring the folder back at any point:

```codescript-toolkit-button
---
caption: Clear every ignore pattern
---
await require('/demoSetup.ts').clearIgnorePatterns(app);
```

Manual equivalent: empty the **Global patterns** text area and apply.

## What you should see

- `Archive/` and both notes vanish from the **Files pane**.
- The backlink from `Old note` disappears from [Shared/Topic](<./Shared/Topic.md>)'s **Backlinks** pane.
- A global **Search** for `Draft` no longer returns the archived note.
- The excluded notes drop out of **Graph view**.

The trailing slash in `Archive/` matters: it targets a folder. See [04 Settings](<./04 Settings.md>) for the setting key this text area writes to, and [02 Allowlist with negation](<./02 Allowlist with negation.md>) for the inverse - hiding everything *except* a few files.

> [!TIP]
>
> The global patterns are stored in the plugin settings, so [Obsidian Sync](https://help.obsidian.md/sync) carries them to your other devices. To keep rules for one device only, write them in the **Local patterns** text area below, which edits a `.obsidianignore` file at the vault root; see [03 Exclude mode and sources](<./03 Exclude mode and sources.md>).
