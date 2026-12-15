# AGENTS.md

Instructions for AI agents using or changing [content-quality-gate](https://github.com/sunderbharathi/content-quality-gate). People: start with README.md.

Pre-publish checks for Markdown and HTML.

## Commands

```
node --test
```
```
node src/cli.js <content-folder> --config gate.config.json
```
```
node src/cli.js <new-folder> --baseline <old-folder>
```

## Rules

- Fix the content, not the config, when a check fails.
- Never add a reviewed-by tag yourself; it records a human review.
- No dependencies. Add a test for any change and run the tests before saying it is done.
- Never commit secrets, real user exports, logs or personal data.
