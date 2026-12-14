# content-quality-gate

[![ci](https://github.com/sunderbharathi/content-quality-gate/actions/workflows/ci.yml/badge.svg)](https://github.com/sunderbharathi/content-quality-gate/actions/workflows/ci.yml)

A pre-publish quality gate for Markdown and HTML content, for the command line and CI. Node 20+, zero dependencies, nothing is sent over the network.

## Quick start

```sh
git clone https://github.com/sunderbharathi/content-quality-gate
cd content-quality-gate
node src/cli.js path/to/content --config path/to/gate.config.json
```

Exit code `0` means no errors (warnings allowed), `1` means at least one error, `2` means bad usage or config. `--json` prints machine-readable output.

## Demo

The example page is a deliberately bad rewrite of `examples/before/walks.md`. This uses the `gate.config.json` in the repository root:

```sh
node src/cli.js examples/content --baseline examples/before --today 2026-06-01
```

```text
error walks.md [title] title is 9 characters (want 15-65)
warn  walks.md [description] missing description
error walks.md:8 [alt] image without alt text
warn  walks.md [thin] 21 words (min 120)
error walks.md:10 [health] dosing or diagnosis wording without a reviewer tag: "If your dog limps, give 5 mg of the tablet."
error walks.md [retention] lost search query "how long to walk a dog"
error walks.md [retention] lost source name "Example Kennel Guide"
error walks.md [retention] lost number 2
error examples/claims.json [claims] claim walk-time: stale: checked 273 days ago (max 180)

1 page(s): 7 error(s), 2 warning(s)
```

## Rules

| Rule | Checks | Default level | Settings (default) |
|---|---|---|---|
| `readability` | Flesch Reading Ease of English body text | warn | `minScore` (50) |
| `textWall` | very long paragraphs | warn | `maxWords` (120) |
| `title` | missing or wrong length | error | `min` (15), `max` (65) |
| `description` | meta or front matter description | warn | `min` (50), `max` (160) |
| `h1` | exactly one H1 in the body | error | |
| `alt` | images without alt text | error | |
| `thin` | too few words | error | `minWords` (300) |
| `duplicate` | pages sharing five-word sequences | error | `similarity` (0.6) |
| `retention` | a rewrite lost a query, source name or number | error | `files` ({}), `numbers` (true) |
| `health` | dosing or diagnosis wording with no reviewer tag | error | `patterns` (extra regular expressions) |
| `claims` | claim ledger is complete and fresh | error | `ledger` (none), `maxAgeDays` (180) |
| `hindi` | long sentences in Devanagari script (rough) | warn | `maxWords` (25) |
| `tamil` | long sentences in Tamil script (rough) | warn | `maxWords` (20) |

The default thresholds are starting points chosen by the author, not research findings. Tune them.

## Config

JSON, passed with `--config` or read from `./gate.config.json`. Each rule takes a `level` of `error`, `warn` or `off` plus its settings. Unknown rule names are rejected.

```json
{
  "rules": {
    "thin": { "level": "warn", "minWords": 200 },
    "claims": { "ledger": "claims.json" },
    "retention": {
      "files": {
        "guides/walks.md": { "queries": ["how long to walk a dog"], "sources": ["Example Kennel Guide"] }
      }
    }
  }
}
```

Keys under `retention.files` are paths relative to the folder you check (just the file name when you check one file). The ledger path is relative to the config file.

**Retention.** With `--baseline <old folder or file>`, a listed query or source that the old page contained must still be in the new one, every number in the old page must still appear, and no page may disappear. Without a baseline, every listed item must be present and numbers are not compared.

**Claim ledger.** A JSON array; every field is required. `checked` is the date a person last verified the quote. Point to an entry from a page with `<!-- claim: walk-time -->`.

```json
[{ "id": "walk-time", "claim": "...", "url": "https://...", "quote": "...", "checked": "2026-01-15" }]
```

**Reviewer tag.** `<!-- reviewed-by: Name -->` covers the paragraph or list item it is in, or the next one if it is on its own.

**Input.** `.md`, `.markdown`, `.html` and `.htm`. Title and description come from single-line front matter values in Markdown, and from `<title>` and the meta description in HTML. In HTML, `script`, `style`, `nav`, `footer` and `template` content is ignored. An HTML `alt=""` is accepted as a decorative image.

## CI

Check out this repository next to your content, then run it:

```yaml
- uses: actions/checkout@v4
  with:
    repository: sunderbharathi/content-quality-gate
    path: .gate
- run: node .gate/src/cli.js content --config gate.config.json
```

## Limits

- It does not judge truth, usefulness or writing quality. A pass is not an editorial review.
- The Markdown and HTML readers are small, not full parsers. Unusual markup (reference-style images, multi-line front matter values, a header or sidebar outside `nav`/`footer`) can be misread.
- Flesch is an English formula, and syllables are estimated from spelling, so scores differ from other tools. Text under 30 words is not scored.
- Hindi and Tamil checks only count words per sentence. They are rough, with no validated readability meaning, especially for Tamil, where one word can carry a whole phrase. Romanised Hindi or Tamil is treated as English.
- The health tripwire is English keyword matching. It will miss unsafe advice and flag harmless lines. It is not medical review, and the reviewer tag is not verified.
- The claim ledger check does not fetch URLs or confirm that a quote is on the page.
- Number retention matches digits as written (commas ignored): `two` and `2`, or converted units, do not match.
- Duplicate detection compares every pair of pages in the run, so it slows down on large sites. It does not look outside the run.
- SEO lengths are character counts, not search result pixel widths.

## Tests

```sh
node --test
```

## Licence

MIT. See [LICENSE](LICENSE).
