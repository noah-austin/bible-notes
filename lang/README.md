# Original-language data

Built by `tools/build_lang.py` from STEPBible data by Tyndale House, Cambridge
(https://github.com/STEPBible/STEPBible-Data), licensed CC BY 4.0. Includes:

- `text/{book}.json.gz`: Greek NT (TAGNT, following NA27/28) and Hebrew OT (TAHOT, Leningrad Codex),
  word by word: `[word, transliteration, English gloss, Strong's, grammar code, dictionary form]`.
  Verse numbers follow English versification.
- `lexicon.json.gz`: Greek (Abbott-Smith based) and Hebrew brief lexicons: `strong -> [lemma, translit, gloss, definition, uses]`.
- `morph.json.gz`: grammar codes expanded into plain parsing.
- `index.json.gz`: every verse each Strong's number appears in.

Attribution: STEPBible.org, Tyndale House Cambridge, CC BY 4.0.

Also `strongs.json.gz` and `strongs-lemmas.json`: Strong's Greek and Hebrew dictionaries (James Strong, 1890, public
domain), from the Open Scriptures JSON edition (github.com/openscriptures/strongs, CC BY-SA), built by
`tools/build_strongs.py`: `G3319 -> [definition, KJV renderings, derivation]`. Shown as "Meaning" on word cards.
