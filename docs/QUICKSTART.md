# AI Source Scraper - Quick Start

This guide is for the browser-extension workflow in v1.8. AI Source Scraper captures the sources shown in AI search source/activity panels and adds research metadata so each capture can be compared or revisited later.

## 1. Open an AI search response

Open a response on a supported AI platform (Claude, Gemini, ChatGPT, Perplexity, Mistral or DeepSeek) that has searched the web.

On Claude, Gemini, ChatGPT and DeepSeek you do **not** need to open the platform's **Sources** or **Activity** panel first. AI Source Scraper discovers the available sources from the page and handles any loading or scrolling needed during the scan. On **Perplexity** and **Mistral**, click the sources button under the answer first, so the **Sources** list opens on the right: some of its sources only appear there, and without it you get only the sources linked in the answer text. On **DeepSeek**, the scraper opens the **"N web pages"** panel itself, because its uncited results only appear there.

The AI Source Scraper panel starts **minimised**, as a small pill in the bottom-right corner. Click the pill to open it; **–** shrinks it back.

## 2. Set the capture metadata

In the floating AI Source Scraper panel, complete the fields in this order:

1. **Capture mode**: `Longitudinal` or `Comparative`
2. **Search condition**: `AI search` or `Agentic AI search`
3. **Prompt condition** (Longitudinal mode only): `Isolated`, `Initial`, or `Follow-up`; or **Prompt framing** (Comparative mode only): `Underspecified`, `Program`, `Anti-program`, or `Ambiguous`
4. **Session label**
5. **AI fieldwork observations**: optional notes about what you observed during the capture

The panel shows Prompt condition in Longitudinal mode and Prompt framing in Comparative mode.

## 3. Scan and add to the session

Click **Scan and add to session**.

The scraper discovers the available sources, loads them as needed, and appends the capture to the current session buffer.

The scan can take a little while to finish, especially when there are many sources. Let the source count settle before starting another capture.

Repeat this process for each prompt or research condition you want to include in the session.

## 4. Export the session

When the session is complete, use **Download all (CSV + JSON + TXT)** to export all three formats together.

You can also expand **Download files separately** to export an individual format.

The session buffer is kept in browser `localStorage` until you clear it, so an accidental page reload should not remove the current research round.

## Naming your captures

Recommended session labels follow:

`{topic}_{prompt_id}_{thread_state}`

Examples:

- `medium_p0_cold`
- `medium_p0_warm`
- `dataviz_m1_cold`

The `thread_state` is appended from the selected Prompt condition:

| Prompt condition | `thread_state` |
|---|---|
| Isolated | `cold` |
| Initial | `cold` |
| Follow-up | `warm` |

A leading platform token or 8-digit date token is accepted and ignored during label parsing because platform and date are captured automatically.

## What the main fields mean

- **Capture mode** records whether the capture belongs to a longitudinal or comparative research design.
- **Prompt condition** records where the prompt sits conversationally.
- **Search condition** records the technical AI search condition under which the response was generated.
- **Prompt framing** records how the prompt is positioned epistemically.

For definitions, examples, code values, and the visual research schema, see **[Research Design & Codebook](RESEARCH-DESIGN.md)**.

## Login conditions

ChatGPT and Gemini can be studied in logged-in or logged-out conditions where anonymous access is available, although usage limits may apply. Claude.ai requires an account to conduct a conversation, so captures from Claude are always from an authenticated session.

Perplexity also works without an account. Mistral and DeepSeek need an account. This means a logged-in versus logged-out comparison is only possible on ChatGPT, Gemini and Perplexity. See *Scraping conditions* in the [README](../README.md) for the full table, including a note on Perplexity's cited and uncited sources.

## Troubleshooting

- **The scan returns 0 sources:** wait for the response and its source data to finish rendering, then try again. You do not need to open the Sources/Activity panel first.
- **The source count is still climbing:** let the scan finish before starting another capture.
- **A download is blocked by the page:** strict Content-Security-Policy settings can interfere with Blob downloads; the scraper includes fallback behaviour where supported.
- **The interface changed:** AI platforms redesign their source panels frequently. Report breakage in the GitHub repository so the detection heuristics can be updated.

## Console workflow

The repository also includes one-shot and buffered console builds for no-install workflows. See the main [README](../README.md) for the current console commands and file descriptions.
