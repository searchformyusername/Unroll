# Unroll

Inspect agent trajectories in your browser.

## Run

Requires Node.js 22.12+.

```sh
npm ci
npm run dev
```

## Features

- Open local files, Google Drive links, or direct URLs, up to 25 MB per file.
- Read ATIF trajectories, OpenAI/Anthropic chats, Claude Code logs, Codex rollouts, and schema 1 JSONL files that start with a `trajectory` event.
- Search with highlights, navigate with arrow keys, and group runs in the sidebar.
- Inspect events, tool results, source records, and run metrics in a resizable pane.
- Open **Context** for a heat map of the prompt tokens each model call recorded. Cells after a compaction are green; select a cell to open its step.
- Chat about a run using your OpenAI, Anthropic, or Gemini API key.
- Download original files or normalized exports.

Token, cache, cost, timing, and reward metrics appear when recorded. Timestamp gaps are not tool durations.

Schema 1 trajectory exports include selected assistant excerpts, tool actions and result statuses. The viewer shows markers for omitted messages. Use **Run metrics** for response tokens or enable **Token usage events** in the timeline.

## Load from URL

In Google Drive, copy a single file’s sharing link. The file must allow anyone with the link to view and download it. In Unroll, choose **Load from URL**, paste the link, and press Enter.

For Drive links, the browser sends the file ID and optional resource key to Unroll’s `/api/drive` route. The route streams the public download from Google without saving it. It uses no Google account or API key. For restricted files, use **Import files** with a local copy.

Other URLs are fetched directly by your browser without credentials and must allow CORS.

## Data

The hosted app sends anonymous pageview and exit events to PostHog. It uses random IDs in local storage to count visitors and sessions. It includes the site, referring origin and browser information. Files, source links, chats and keys stay out of analytics. Do Not Track and Global Privacy Control disable it.

Runs, chats, and preferences are saved in your browser. Chat sends the selected context directly to your provider; API charges apply.

Saved API keys are unencrypted in localStorage. Use the trash button beside a key to clear it.

Never commit private trajectories or API keys.

## Build and test

```sh
npm test
npm run build
```

On Vercel, deploy the repository with Vite and the included `api/drive.ts` function. Both `npm run dev` and `npm run preview` serve the route locally. A static deployment of `dist/` alone supports local files and direct URLs only.
