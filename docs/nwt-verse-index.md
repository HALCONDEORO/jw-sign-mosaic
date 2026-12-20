# Verse numbers used for typed references

The single-page app embeds a numeric index from the official [English New World Translation, 2013 revision](https://www.jw.org/en/library/bible/nwt/) and [Spanish New World Translation, 2019 revision](https://www.jw.org/es/biblioteca/biblia/nwt/). This keeps typing offline and independent of which sign languages happen to have video. The index includes the highest verse number for each of 1,189 chapters and lists gaps and numbered omissions separately. It does not include Bible text.

The edition downloads used to generate the index:

| Official JW.ORG EPUB | SHA-256 |
| --- | --- |
| [English 2013 revision](https://cfp2.jw-cdn.org/a/8b30f9/4/o/nwt_E.epub) | `2d406bb45c36502f0489258020e43f39a5f1da59944251705ece95828fa49cd7` |
| [Spanish 2019 revision](https://cfp2.jw-cdn.org/a/03d7c7/3/o/nwt_S.epub) | `f8ff312c81856966298cd4bab33d2fee4a5ae5d304d839047fc0224f95843e79` |

To regenerate: `python3 scripts/nwt-verse-index.py nwt_E.epub nwt_S.epub`. It follows each book and chapter's EPUB navigation and reads the verse anchors. It only prints JavaScript if the two editions agree on every chapter's verse numbering, including omissions. Do not commit the EPUBs or their text.

A valid reference establishes only that the verse exists. A specific sign language may have no chapter video or no verified verse marker. The existing per-language media rules still apply; the app does not substitute a different passage.
