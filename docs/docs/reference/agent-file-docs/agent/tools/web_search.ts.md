# apps/ai-agent/agent/tools/web_search.ts

Web search through Firecrawl `/search`; replaces eve's built-in `web_search`.

## Input

`query`, `limit` (1-10, default 5), `recency` (any/day/week/month/year), `scrape` (boolean).

## Behavior

- Maps `recency` to Firecrawl `tbs` (`qdr:d`, `qdr:w`, `qdr:m`, `qdr:y`).
- Returns `{query, results: [{url, title, snippet, markdown?}]}`; snippets are cut to 500 chars; with `scrape`, main-content markdown is capped at 8000 chars per page.
- Not hidden in Plan mode (read-only).

## Connections

- `firecrawl` SDK, env `FIRECRAWL_API_KEY`, type `SearchOutput` from `@repo/shared/tools`.
- Docs: [../../../../features/skills-browser-search-shell.md](../../../../features/skills-browser-search-shell.md).

## Notes

- Scraped content is untrusted data.
