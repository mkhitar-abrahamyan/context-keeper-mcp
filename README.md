# context-keeper-mcp

Local-first cross-session project memory MCP server fully compatible with the `.context/` Version 5 Markdown format used by `SkillMaster`'s `context-keeper` skill (`ctx.mjs`).

## Tools

- `ctx_init` — Initialize `.context/` (or `<contextDir>/<project>/`) with `.gitignore` and `README.md`.
- `ctx_start` — Start a conversation record (carrying over Goal, Next actions, Decisions, Dead ends, Open questions) or reuse an existing `session` record.
- `ctx_resume` — Load the latest open record (or a specific `file`/`session`/`task`) with git drift, check freshness, structured sections, and Markdown brief.
- `ctx_note` — Append a structured item (`done | next | decision | dead-end | question | note`). Refuses secrets unless `mask: true`.
- `ctx_update_section` — Replace a named Markdown section (`Goal`, `Done`, `Next actions`, `Decisions`, `Dead ends`, `Open questions`, `Notes`).
- `ctx_save` — Refresh git head/fingerprint, check secrets, update status, and atomically regenerate `index.md` + `BRIEF.md`.
- `ctx_list` — List records with status, updated timestamp, and stale check count.
- `ctx_search` — Search across all historical conversation records by keyword, optional section (`Decisions`, `Dead ends`, etc.), and task filter.
- `ctx_check_record` — Run a verification binary (`shell: false`, with Windows `npm`/`npx` CLI shim resolution) and record pass/fail against the pre-run code fingerprint in `checks.jsonl`.

## Resources

- `context://brief` — Latest open task brief (`.context/BRIEF.md`)
- `context://index` — Index table of all conversation records (`.context/index.md`)

## Security & Configuration

- `CONTEXT_ALLOWED_ROOT` — Optional root directory jail; when set, `projectDir` and `contextDir` cannot resolve outside it.
- `CONTEXT_ALLOWED_CHECK_BINS` — Optional comma-separated allowlist for `ctx_check_record` (defaults to `node,npm,npx,pnpm,yarn,git,tsc,vitest,jest,playwright,pytest,python,python3`; pass `*` to disable).

## Quick Start (MCP Config)

```json
{
  "mcpServers": {
    "context-keeper": {
      "command": "npx",
      "args": ["-y", "context-keeper-mcp"]
    }
  }
}
```

## Diagnostics

```bash
npm run build
node dist/index.js --doctor
```
