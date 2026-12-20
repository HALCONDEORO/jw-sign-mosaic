"""Print the numeric-only JavaScript index from the official EN and ES NWT EPUBs.

Usage: python3 scripts/nwt-verse-index.py nwt_E.epub nwt_S.epub
The two books must agree exactly before any index is printed. No Bible text is emitted.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile


def elements(data, tag):
    return ET.fromstring(data).iter(f'{{http://www.w3.org/1999/xhtml}}{tag}')


def verse_index(epub):
    counts, omitted = [], {}
    verse_id = re.compile(r'chapter(\d+)_verse(\d+)')
    with ZipFile(epub) as z:
        def epub_file(path):
            if not re.fullmatch(r'(?:biblebooknav|biblechapternav\d+|100106\d+(?:-split\d+)?)\.xhtml', path):
                raise ValueError(f'Unexpected navigation target: {path}')
            return z.read('OEBPS/' + path)

        books = list(elements(epub_file('biblebooknav.xhtml'), 'a'))
        if len(books) != 66:
            raise ValueError('Expected a 66-book edition')
        for book, link in enumerate(books, 1):
            path = link.attrib['href']
            if path.startswith('biblechapternav'):
                chapters = []
                for a in elements(epub_file(path), 'a'):
                    label = ''.join(a.itertext()).strip()
                    if label.isdecimal():
                        chapters.append((int(label), a.attrib['href']))
            else:
                chapters = [(1, path)]
            if [ch for ch, _ in chapters] != list(range(1, len(chapters) + 1)):
                raise ValueError(f'Nonconsecutive chapter navigation in book {book}')
            counts.append([])
            for chapter, path in chapters:
                # Follow the chapter's actual navigation target, never a guessed document ID.
                body = ET.fromstring(epub_file(path)).find('{http://www.w3.org/1999/xhtml}body')
                verses = {}
                current = None

                def scan(node, ignore_text=False):
                    nonlocal current
                    match = verse_id.fullmatch(node.attrib.get('id', ''))
                    if match:
                        ch, number = map(int, match.groups())
                        current = number if ch == chapter and number else None
                        if current is not None:
                            if current in verses:
                                raise ValueError(f'Duplicate anchor: {book}:{chapter}:{current}')
                            verses[current] = []
                    # The bare number and footnote link are not Bible text. The remaining
                    # text distinguishes an actual verse from a printed omission marker.
                    ignore_text = ignore_text or node.tag.endswith(('}sup', '}a'))
                    if current is not None and node.text and not ignore_text:
                        verses[current].append(node.text)
                    for child in node:
                        scan(child, ignore_text)
                        if current is not None and child.tail and not ignore_text:
                            verses[current].append(child.tail)

                # The last verse in some chapters precedes footnotes within the same body;
                # structural flags below keep chapter tail commentary out of marker checks.
                content = next((n for n in body.iter() if n.attrib.get('id') == 'article'), body)
                scan(content)
                if not verses:
                    raise ValueError(f'No verse anchors: {book}:{chapter}')
                last = max(verses)
                counts[-1].append(last)
                missing = [n for n in range(1, last + 1)
                           if not re.sub(r'[\s\u2012-\u2015-]+', '', ''.join(verses.get(n, ())))]
                if missing:
                    omitted[f'{book}:{chapter}'] = missing
    if sum(map(len, counts)) != 1189:
        raise ValueError('Expected 1,189 chapters')
    return counts, omitted


def main():
    en, es = (verse_index(Path(p)) for p in sys.argv[1:])
    if en != es:
        differences = [(key, en[1].get(key), es[1].get(key))
                       for key in sorted(en[1].keys() | es[1].keys()) if en[1].get(key) != es[1].get(key)]
        raise ValueError(f'Numeric indices differ: chapter maxima match={en[0] == es[0]}, omission differences={differences}')
    print('const NWT_VERSE_LAST = [')
    for book in en[0]:
        print('  ' + json.dumps(book, separators=(',', ':')) + ',')
    print('];')
    print('const NWT_VERSE_OMITTED = ' + json.dumps(en[1], separators=(',', ':')) + ';')


if __name__ == '__main__':
    main()
