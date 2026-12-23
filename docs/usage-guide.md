# Usage guide

JW Sign Language Mosaic is a single web page that plays the same jw.org video publication in several sign languages at once, side by side, streamed from the official jw.org servers.

Open it here: **https://halcondeoro.github.io/jw-sign-mosaic/**

The interface is available in English and Spanish (the ES / EN buttons in the top right corner). All control names below are the English ones.

## Quick start

1. Open the page. On a fresh visit (no shared link and no saved selection), eight common sign languages load as tiles, each paused on its first frame. Nothing plays by itself.
2. (Optional) Open **Change**, pick a passage or programme for all tiles, and press **Apply to all**.
3. Press **Play** in the top row. That button becomes **Pause** during playback. Every ready tile starts together; tiles still loading, failed or unavailable are skipped and reported.

## The mosaic

Each tile shows the full language name and code and the passage or publication that it requested. **Change this language** opens the settings for that tile only. Its **More** menu contains audio, picture in picture (when supported), fullscreen, removal and the star to feature the tile without changing playback.

Open **Languages** to add a tile. Under **More → Saved mosaics**, save named copies of any selection, reopen them or remove them. Named copies are local to this browser; opening one does not replace the default mosaic. The top-level **More** contains quality, volume, shared links, global seeking, synchronisation and bulk or removal controls.

## Choosing what to watch

Each tile has its own Section and Publication selectors, so it can choose among the supported sections and the publications available for that language. A tile only ever plays a publication that exists in its language:

- **Section** groups the video library as on jw.org: JW Broadcasting monthly programs plus the collections (programs, music, series, children's videos, meetings and ministry, ministry tools, Bible, movies, interviews and more).
- **Publication** lists the videos in that section, including books and brochures that have video. Publication titles follow the interface language (English or Spanish); items that exist only in sign languages keep their sign-language title.

## Global search

Open **Change** and use the single **Search everything** field without choosing a section first. Bible references such as `Jn 3:16` or `Psalm 23` and the checked publication titles/codes appear as you type. Press **Search** to add titles from all 15 video sections. Choose a result (its section is shown below the title) to show and start the exact matching videos together. The title and selectors update immediately; you do not have to press Apply or Play. Merely typing or searching changes nothing. Manual selectors still have their own Apply button. For a known publication, you can add its checked video position, for example `gwt #3`.

The video search uses official catalogue titles from English/ASL or Spanish/LSE, plus every sign language selected in your mosaic. It never loads other language catalogues for search. One press starts all 15 video sections, starting with the two reference catalogues and then including the other selected languages. Titles appear progressively. Check the coverage line or expand it to see the count per catalogue. Requests are limited to three at a time, or one with Data Saver. **Pause search** stops queuing new sections; **Resume search** continues where it stopped without repeating completed sections. **Retry sections** repeats only retryable failures. A listing the source does not provide is marked separately and not retried. A result does not guarantee a playable version in every sign language. It does not search the words inside Bible verses, publications, or videos. Use the **Search text in the library** link to open the official full-text search with the current query. Your search text is sent to the library only when you activate that link, not with Mosaic catalogue requests.

You can also change every tile from the section selectors. Each tile loads the exact program in its own sign language when available.

## Bible passage mode

To change the section for one tile, open **Change this language** in that tile. The exact book/chapter/verse picker is under the top-level **Change** control.

Type a reference, then choose the Bible result to show it and start the available videos. Alternatively use the Bible book, chapter and optional verse menus, then press **Apply selection** (or **Apply to all** with no search draft). An invalid verse is not offered as a Bible result. An existing verse can still be applied when one of your sign languages has no video for it.

- Each chosen tile loads that chapter in its own language. Applying a search result starts each available tile at its own verse marker. Applying from the selectors leaves them paused; **Play all** starts them at the same verse.
- With a verse selected, each playing tile loops that verse (from its verse marker to the next one; the last verse ends with the chapter). **Whole chapter** plays straight through.
- Verse markers are per language, so tiles loop independently. Seeking by hand is always respected.
- Strict availability: a language without the chapter, or without a marker for the chosen verse, shows the black "Not available in this language" cell. It never loads a different passage or the chapter from its start.

## Playing in sync

The line below **Play** shows how many videos are ready, loading, unavailable, or failed. A language that is still waiting for a catalogue check, or whose verse playback format has not been verified, is counted as unchecked rather than missing. Use **Retry failed** for errors; a missing video is not a failure.

- **▶ Play all** and **⟳ Sync** pause every tile, wait until each one can show a frame, seek them to a common timestamp and then start them together. Tiles still loading are skipped and reported ("N not loaded yet; press Sync when they are ready"). With a Bible verse selected, each tile starts at its own language's verse marker instead of a common timestamp, so start positions differ by language. If the browser blocks playback (for example with sound), the mosaic shows a notice; press Play or Sync to try again.
- **⏸ Pause all** pauses everything.
- **Jump all to the same position**: the long slider moves every video to the same relative position (same percentage through each video), and **−10 s** / **+10 s** nudge all of them together. Outside Bible mode there are no chapter or song markers to jump to, so jumping is position based.
- **Volume** is a single shared slider that sets the loudness of every tile. Only one tile has sound at a time: the tile's own audio button (or unmuting from its player controls) chooses which tile is audible, and the rest mute automatically.
- **Quality** (240p / 480p / 720p) switches every loaded tile to that resolution when the publication offers it. 240p is the default because it is the easiest on data and battery with many tiles. Switching keeps each video's position and play/pause state.
- **Keyboard shortcuts**: **K** or **Space** toggles play (pauses everything if anything is playing, otherwise starts the mosaic together), **S** syncs, **J** or **←** skips back 10 s, **L** or **→** skips forward 10 s. Shortcuts never fire while you type in a field or while a button is focused.

## Adding and removing languages

- **＋ Add language…** opens a searchable list of every sign language in the official jw.org catalogue (search by name or code).
- **Add all catalogue languages…** adds the whole catalogue one language at a time after a confirmation, keeping the current program. **Stop adding** cancels the bulk add partway.
- **✕ Remove all** clears the mosaic after a confirmation.
- There is no fixed tile limit, but many simultaneous videos can exhaust memory, battery or data. Add only what your device handles. The player prefers the 240p MP4 rendition when available, otherwise the lowest available MP4 resolution, so each extra stream costs less memory, battery and data.
- If a translation of the current program does not exist, the added tile says so instead of substituting another program.

## When something is not available

If a language does not have the chosen publication, its tile is black and says **Not available in this language**. The page never shows a different video in its place.

## Retry failed

If some tiles fail to load, a **↻ Retry failed (N)** button appears and reloads only those tiles. A retried tile loads paused and joins the next Play all. Tapping a failed or slow tile retries just that one.

## Tile order

Tiles that loaded come first, then tiles with a load error, then tiles whose language has no such video. Within each group, tiles keep the order you added them. Tiles are moved, not rebuilt, so playing videos are not interrupted, and a failed tile that later loads moves back up.

## Sharing the mosaic

**🔗 Copy link** builds a URL with the full mosaic state: your language list plus, for every tile, its own section and publication. Anyone opening it gets the same mosaic, paused and ready to play. Tile order, the featured tile, volume and playback position are not in the link. The link goes to your clipboard when the browser allows it; otherwise the page shows it in a prompt for you to copy.

## What the page saves

Your selection (languages, section and program per tile), the featured tile, the chosen quality and the volume persist in your browser's localStorage, so the mosaic comes back as you left it. The catalogue and publication listings are also cached there as metadata (titles and links only, never media) so the page opens instantly; if the jw.org API is unreachable, the saved lists are shown with the date they were last updated. If the browser blocks storage or the quota is full, the page keeps working normally; it just does not save.

## Capacity note

Start with the usual eight and add more. Actual capacity depends on your device and connection: many simultaneous streams can exhaust memory, battery or data, and small screens make small video harder to watch. Add only what your device handles.
