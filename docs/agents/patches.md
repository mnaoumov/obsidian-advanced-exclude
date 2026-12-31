# `src/patches/`: the patches on Obsidian internals

- `adapter-patch-component.ts` — dispatches to file-system or capacitor variant
- `adapter-patch-base-component.ts` — shared `MonkeyAroundComponent` base for both adapter patches
- `file-system-adapter-patch-component.ts`, `capacitor-adapter-patch-component.ts` — patch `reconcileFile{Creation,Internal}`
- `vault-load-patch-component.ts` — intercepts initial vault load
- `file-explorer-view-on-create-patch-component.ts` — patches `FileExplorerView.onCreate`
- `metadata-cache-initialize-patch-component.ts` — batches the related-links passes of `metadataCache.initialize`'s startup purge
- `metadata-cache-save-file-cache-patch-component.ts` — a parse still in flight when its file is hidden finishes after the hide and calls `saveFileCache`; the entry goes into the file's hide snapshot (`ManualIndexHider.captureFileCache`), not the index. Written to the index, it made `resolveLinks` throw on the missing file, which stopped Obsidian's link resolver loop until a reload, so no link resolved again. Guard: `src/index-projection/hide-during-parse.desktop.integration.test.ts`, red with the capture disabled
