# Contributing

- Node 20 or newer. No dependencies, no build step, ES modules only.
- Run `node --test` before opening a pull request. Add a test for each behaviour change.
- Keep it working on Windows and Linux (forward slashes in reported paths, LF line endings).
- New rules need a default level in `DEFAULTS` (`src/gate.js`), a row in the README table and a note on what they cannot detect.
- Use made-up or openly licensed example content. No private data.
