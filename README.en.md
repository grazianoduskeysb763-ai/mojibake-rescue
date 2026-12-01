# mojibake-rescue

[![ci](https://github.com/grazianoduskeysb763-ai/mojibake-rescue/actions/workflows/ci.yml/badge.svg)](https://github.com/grazianoduskeysb763-ai/mojibake-rescue/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-informational.svg)](LICENSE)

> Rescue Chinese text from mojibake: turn `锟斤拷`, `鏂囦欢` and `cafÃ©` back into readable text, and export CSV files that Excel opens correctly.

When Excel shows `濮撳悕` instead of `姓名`, or a pasted string turns into `â€™`, the data is usually intact — the bytes were simply decoded with the wrong encoding. This tool detects the real encoding, repairs the already-corrupted text, and converts files to UTF-8 (optionally with BOM) so modern tools open them correctly.

Everything runs locally. No network calls, no uploads.

## Quick start

```bash
# Option 1: install straight from the GitHub release (no npm account needed)
npm install -g https://github.com/grazianoduskeysb763-ai/mojibake-rescue/releases/download/v0.1.0/mojibake-rescue-0.1.0.tgz

# Option 2: npm (once published)
npm install -g mojibake-rescue

mojibake detect sales.csv
mojibake fix sales.csv --bom      # writes sales.utf8.csv, opens cleanly in Excel
mojibake repair broken.txt        # repair and print to stdout
mojibake serve --port 18080       # drag-and-drop web UI
```

## What it handles

| Capability | Detail |
|---|---|
| Detection | UTF-8, UTF-8 BOM, UTF-16LE, GB18030/GBK, Big5, Shift-JIS, EUC-KR, Windows-1252 |
| Repair | UTF-8 read as GBK / Big5 / Latin-1, GBK read as Latin-1, stacking of multiple bad decodes |
| Conversion | Targets `utf-8`, `gb18030`, `big5`, `utf-16le`; optional BOM |
| Batch | Recursive directories, output directory, in-place with `.bak`, `--dry-run` |
| Automation | `--json` output and meaningful exit codes |

## How it works

1. A byte-order mark wins outright.
2. Strict UTF-8 validation rules out UTF-8 without guessing.
3. Remaining candidates are decoded strictly and scored by **frequent-character hit rate**: real Chinese prose is dominated by a small set of common characters, while wrong-encoding output (`鏂囦欢`) is dense in rare ideographs. This separates the cases that byte statistics cannot.
4. Repair is a lossless round trip — re-encode with the wrong encoding, decode with the right one — and is accepted only when text quality measurably improves, so clean text is never rewritten.
5. CJK lookup tables are generated from the same decoder that reads the bytes, because iconv and ICU disagree on a few code points.

## Limitations

- Bytes already lost (shown as `�`, U+FFFD) cannot be recovered; the tool keeps the marker and reports how many bytes were lost instead of pretending success.
- Automatic detection is not infallible: GB and Big5 byte spaces overlap, so short files can be ambiguous. `--json` exposes confidence and alternatives; use `--to` to be explicit.
- Encoding only: CSV delimiters and Excel cell types are out of scope.

## Development

```bash
npm test        # 33 tests: detection / repair / conversion / CLI / HTTP
npm run demo    # generate fixture files in demo/
npm start       # serve the web UI
```

Zero build step, no framework. The only runtime dependency is `iconv-lite`, used for non-UTF-8 output. Requires Node.js >= 20 with full ICU.

## License

MIT
