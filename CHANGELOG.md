# Changelog

## Unreleased

- Leave slow video downloads running after the loading warning and keep them out of the failed-video retry list. Only a browser-reported media network error triggers an automatic retry.

- Repeat a synchronized group of full videos from the beginning after its remaining videos finish. Pause all stops the repeat. A failed or missing track does not block it.

- Retry network failures or stalled starts once automatically. The compact retry button affects only failed videos or incomplete lists; a recovered full video can rejoin a matching video already playing. Match the current songbook across signed and spoken catalogues without substituting the previous songbook.
- Choosing a search result updates the title and selectors, and starts the available matching videos together without Apply. Startup and selector-only changes still leave playback paused.

- One Search now covers every video section without repeated clicks, with visible progress and an option to pause and resume.

- Search Bible references, publications and all video sections from one field without changing the mosaic until Apply.

- Shorten the Change panel and identify the active source directly on Apply.

- Keep the selector menus visible while typing a Bible reference and show which input Apply will use.

- Show how many videos are ready, loading, unavailable or failed before playing.

- Save and open multiple named mosaics in the current browser without replacing the default mosaic just by opening one.

- Type or paste a Bible reference under Change, preview what it means, and apply it to all languages only when ready.

- Keep manual pauses in effect and keep individual video seeks within an exact Bible verse. A last verse started from its own player repeats after a natural ending. Pause all also clears pending playback when video quality changes.

- Keep saved and pending languages intact during startup. Apply to all includes languages not yet mounted.
- Ignore stale collection responses, wait for a selected item before Apply, and retry failed collection requests instead of the previous video.

- Open shared links in the current tab without overwriting the saved mosaic. Saving a shared view is explicit. Individual publication choices stay separate from the common selection.
- Keep an intentionally empty mosaic on reload and explain when there is nothing to share.

- Bring the selected passage, play/pause and language controls to the top. Fold secondary controls into More and separate a tile’s programme choice from Apply to all.

- Keep an unapplied book, verse, publication or section when switching interface language. Refresh numbered verses after adding a source and do not mislabel a heading marker as verse zero.
- Use another selected language when the first has no programme list, and show the progress of a playing tile when one is available.

## 1.5.1

- Preserve an exact Bible verse in the shared mosaic selector while the language list loads, including when the first language has no verse markers.
- Keep the global position slider and ±10-second buttons inside each sign language’s selected verse when its start and end markers are known.

- Show languages that have the selected video first, then unchecked cards and retryable failures, with confirmed unavailable languages last. This also applies after adding all languages, changing the selection or reopening a large grid. A starred tile leads only within its group.
- Keep the shared selection separate from per-language overrides when opening or copying a mosaic link.
- In browsers with state-preserving DOM moves, keep playing videos, focus and fullscreen state when cards change order.

## 1.5.0

- Share simultaneous requests for the same catalogue category or subcategory instead of downloading it twice. Completed and failed requests are not retained by this request-sharing layer.
- Skip verse timing reads for tiles playing complete videos. Selected verses keep the same loop behaviour.
- Includes changes already deployed since 1.4.0: publication search and the January study book, M4V support for complete videos, and bulk language cards that appear before their videos load.

## 1.4.0

- Put Bible books, chapters and verses first, followed by other publications.
- Added the offline synthetic layout demo and updated the browser-storage and privacy documentation.

## 1.3.0

- Video quality selector: 240p (default), 480p or 720p when the publication offers them. Switching swaps every loaded tile to the new resolution, keeping position and play/pause state.
- Share links carry the full mosaic state: when some tiles play a different publication than the shared one, the link restores each tile as it was.
- Keyboard shortcuts: K or Space toggles play, S syncs, J/Left and L/Right skip 10 s. Shortcuts never fire inside form fields or on focused buttons; toolbar buttons advertise their key with aria-keyshortcuts.
- Metadata cache: the sign-language catalogue and publication listings are kept as metadata (titles and links only, never media) so the page opens instantly and still shows its lists when the jw.org API is unreachable, labelled with the date of the saved copy. Videos always stream live.
- Featured tile: the star button on a tile makes it span the full width at the top of the mosaic; the choice persists and featuring never reloads or reseeks the video.
- Picture in picture: a per-tile button floats that video in a floating window, shown only in browsers that support it.

## 1.2.0

- Docs: 20-language screenshot, publications feature note, terms and takedown (#17).
- Page metadata: favicon, Open Graph tags, noscript fallback (#18).
- Repository hygiene: package.json, SECURITY, issue templates, gitignore, architecture note (#19).

## 1.1.0

- Bible passage picker: compare the same verse across sign languages; a chosen verse repeats.
- Strict availability: a language without the chapter or verse marker shows "Not available".
- Publications: books and brochures with video, in any sign language.
- Tile order: working first, then load errors, then unavailable.
- Storage-safe preferences when `localStorage` is blocked or full.
- Sync, shared volume, share link, jump all and retry failed.

## 1.0.x and earlier

See the tags and merged pull requests.
