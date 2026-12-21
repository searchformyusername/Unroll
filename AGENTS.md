# Unroll

- Keep trajectory parsing and storage in the browser. Local files and direct URL imports stay in the browser. For public Google Drive links only, the user authorized a read-only /api/drive route that streams the file from Google without saving it. Never introduce an upload service, remote fonts, or automatic external image loading. The only authorized analytics is anonymous PostHog web traffic on production hosts. Never send trajectory data, source URLs, file names, keys, chat content, or interaction recordings.
- The user explicitly authorized opt-in Chat Agent calls directly to Anthropic, OpenAI, and Gemini. Send context only after an explicit chat submission, explain the destination and scope, and the user explicitly authorized storing provider keys in localStorage on Save key. Label that storage is unencrypted, provide immediate clear controls, and never include configured keys in IndexedDB, exports, logs, or commits.
- Never copy, stage, commit, or push confidential trajectories. Read private test samples in place. Use only synthetic fixtures in source and tests. Do not put private paths or transcript excerpts in documentation.
- Preserve source qualifiers: timestamp intervals are not tool durations; reward, costs, tokens, latency, and success must never be inferred from narrative text.
- Run `npm test` and `npm run build` for meaningful behavior changes. Verify drag, file input, keyboard, and storage behavior in a browser.
- When interacting with Cloudflare, use the cf CLI unless the project has a Wrangler configuration file.
