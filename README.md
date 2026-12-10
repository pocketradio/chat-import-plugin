# Chat Import Plugin

An Obsidian plugin that imports public ChatGPT share links into clean Markdown notes.

## Features

- Supports `chatgpt.com/share/...`, `chatgpt.com/s/...`, and legacy `chat.openai.com/share/...` links.
- Uses ChatGPT's structured public share endpoint rather than scraping rendered HTML.
- Preserves visible user and assistant messages, Markdown, and image placeholders.
- Preserves JSON, graphs, charts, tables, code, execution output, generated images, animations, videos, and unknown structured parts as readable Markdown or explicit asset references.
- Writes YAML frontmatter with title, source, provider, timestamps, and import time.
- Creates duplicate-safe filenames under a configurable vault folder.
- Fails closed on unsupported hosts, malformed IDs, private/deleted links, and empty conversations.

## Installation

Copy `manifest.json`, `main.js`, and the `src/` directory into:

`.obsidian/plugins/chatgpt-share-importer/`

Add `chatgpt-share-importer` to `.obsidian/community-plugins.json`, restart Obsidian, and run **Import ChatGPT share link** from the command palette.

## Development

Plain CommonJS JavaScript; no runtime dependencies or build step.

- `src/url.js` — strict share-link validation
- `src/api.js` — public endpoint access and response validation
- `src/parser.js` — conversation filtering and message extraction
- `src/markdown.js` — frontmatter, filenames, and Markdown rendering
- `src/vault.js` — duplicate-safe vault writes
- `src/ui.js` — modal and settings UI

Run tests with:

```powershell
node --test test
```
