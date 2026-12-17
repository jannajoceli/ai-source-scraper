# Changelog

All notable changes to the AI Source Scraper are documented here.

## v1.8.0 — 2026-12

### Added
- **Perplexity** (perplexity.ai; works without an account), **Mistral** (chat.mistral.ai, branded "Vibe"; account required) and **DeepSeek** (chat.deepseek.com, "DSeek" in the UK; account required; the scan opens its "N web pages" panel itself, so uncited results are captured as `retrieved_only`).
- **`citation_status`** column: `cited` (the answer links to the source), `retrieved_only` (the platform lists it as searched or read, but the answer does not cite it), or blank (the platform does not show the difference, or the page does not reveal it when you scan).
- **`search_query`** column: the search query the platform shows it ran for the source (Mistral); blank otherwise.
- Mistral's collapsed "Searched" list is captured, so results it retrieved but never cited are included and marked `retrieved_only`.
- `extension/` folder with the extension source (`manifest.json`, `content.js`, icons).

### Removed
- **The Tampermonkey userscript (`ai-source-scraper.user.js`) is retired.** Use the browser extension, or the console version where you cannot install it. The userscript up to v1.8.0 remains available in earlier releases on GitHub and Zenodo; copies already installed keep working, and if the extension is installed too, its panel replaces the userscript's.

### Changed
- The panel always starts **minimised**, as a pill in the bottom-right corner; click to open, **–** to shrink it back.
- Titles: when a source appears both in the answer and in a sources panel, the panel card's title and description are kept instead of the surrounding paragraph. Perplexity's short site labels are no longer saved as titles; Mistral titles come from its search-result links.

### Fixed
- The scraper no longer captures its own panel links. v1.3.1–v1.7 could record the footer's "Zenodo DOI" link as a source; remove rows containing `zenodo.20945556` from exports made with those versions.
- Library "full text" links (libkey.io) that Perplexity adds for signed-in users are excluded.

### Notes
- Perplexity's Sources panel mixes cited and uncited sources (test of 16 Dec 2026: 10 listed, 7 cited, 3 never cited). Sources linked in the answer text are marked `cited`; sources cited only through "+N" chips cannot be identified from the page, so they stay blank.
- Extension, userscript and buffered console build export identical columns in identical order.

## v1.2.0 — 2026-07

### Added
- **Buffered console build** (`ai-source-scraper-console-buffered.js`): paste once, scan
  repeatedly, download one merged CSV/JSON per thread. Supports run → pause → run → pause
  across a multi-prompt conversation, for longitudinal capture within a single thread.
- **Reload-safe buffer**: the buffer persists to `localStorage` after every scan and
  rehydrates on load, so an accidental tab reload no longer loses a round.
- **`file_id`** column — the label passed to each scan; the join key linking every source
  back to its prompt, chat export, screenshot, and notes.
- **Auto-split columns** `topic`, `prompt_id`, `thread_state`, parsed from `file_id` by
  pattern (position-independent, so `medium_m1_warm` and `chatgpt_20260715_medium_m1_warm`
  parse identically). Plus `capture_date` and an optional `note` (2nd argument to `scan`).
- **Public API** on the buffered build: `aiSourceScraper.scan(file_id[, note])`, `.csv()`,
  `.json()`, `.clear()`, `.status()`, `.buffer` (aliases: `grab`, `ass`).

### Changed
- Standardised on the 1.x release line; dropped the ambiguous internal "v3" label from the
  console header.
- Console output schema now matches the extension/userscript, plus the additive
  longitudinal columns above.

### Notes
- The original one-shot console script (`ai-source-scraper-console.js`) is retained for
  quick single captures.
- Extension / userscript capture behaviour is unchanged. To emit the same longitudinal
  columns there, add the `parseId` split to `extension/content.js`.

## v1.1.0
- Extension, userscript, and one-shot console version; panel vs. inline `source_type`;
  `clean_url` tracking-param stripping; per-scan `capture_id`; `session_label` field.
