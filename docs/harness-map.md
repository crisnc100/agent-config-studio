# Harness map discovery

`GET /api/harness/map` discovers this machine's local agent setup as a read-only v1 graph. Discovery runs locally with no AI calls, no spawned processes, and no writes.

## Coverage

Each row below comes directly from the reader table in `lib/harness-map.js`.

| Environment | Id | Kind | Level | Note |
|---|---|---|---|---|
| Claude Code | `claude` | `instructions` | `read` | CLAUDE.md in ~/.claude and in projects inside your folders |
| Claude Code | `claude` | `skill` | `read` | ~/.claude/skills, enabled plugin skills and project .claude/skills |
| Claude Code | `claude` | `subagent` | `read` | ~/.claude/agents |
| Claude Code | `claude` | `command` | `read` | ~/.claude/commands |
| Claude Code | `claude` | `hook` | `read` | hooks in settings.json and files in ~/.claude/hooks |
| Claude Code | `claude` | `mcp-server` | `read` | names and transport from ~/.claude.json and project .mcp.json |
| Claude Code | `claude` | `settings` | `read` | settings.json, settings.local.json and config files in ~/.claude |
| Codex | `codex` | `instructions` | `read` | AGENTS.md in ~/.codex and in projects |
| Codex | `codex` | `skill` | `read` | ~/.codex/skills and ~/.agents/skills |
| Codex | `codex` | `subagent` | `not-read` | ACS has no reader for Codex subagents yet |
| Codex | `codex` | `mcp-server` | `partial` | server names from config.toml only |
| Codex | `codex` | `rule` | `read` | rules files in ~/.codex/rules |
| Codex | `codex` | `settings` | `read` | ~/.codex/config.toml |
| Cursor | `cursor` | `rule` | `read` | .cursor/rules in projects |
| Cursor | `cursor` | `hook` | `read` | hooks in ~/.cursor/hooks.json |
| Cursor | `cursor` | `settings` | `read` | ~/.cursor/hooks.json and ~/.cursor/cli-config.json |
| Cursor | `cursor` | `mcp-server` | `not-read` | Not read: it may hold credentials |
| Antigravity | `agy` | `instructions` | `read` | ~/.gemini/GEMINI.md and AGENTS.md |
| Antigravity | `agy` | `settings` | `read` | ~/.gemini/config/mcp_config.json (presence only) |
| Antigravity | `agy` | `mcp-server` | `not-read` | Not read: it may hold credentials |
| Grok | `grok` | `instructions` | `read` | ~/.grok/AGENTS.md |
| T3 Code | `t3` | `instructions` | `not-read` | ACS has no reader for T3 Code settings; the agents it runs appear under their own harness |
| Custom CLIs | `custom:<key>` | `instructions` | `read` | Configured instruction file from `~/.agent-config-studio/harnesses.json` |

Shared items (roles from `~/.agent-config-studio/roles.json` or referenced default roles, `~/.agents/skills`, and installed packs from `~/.agent-config-studio/packs/state.json`) appear when present; a setup without ACS packs or roles works with zero role and pack nodes.

## What is never read or sent

- **Credentials and denied paths**: `~/.claude/.credentials.json`, `~/.codex/auth.json`, `~/.grok/auth.json`, `~/.cursor/mcp.json`, `~/.gemini/config/mcp_config.json`, `~/.gemini/antigravity-cli/`, and any file denied by `lib/paths.js` are never opened. Cursor and Antigravity MCP config files appear only by presence (`status: "not-read"`).
- **MCP secrets**: command lines, URLs, arguments, environment variables, and headers in `~/.claude.json`, `.mcp.json`, and `config.toml` are never sent. Only server names and normalized transport (`stdio`, `http`, `sse`) leave the server.
- **Hook commands**: raw hook command strings are never sent. A hook's `script` field is sent only when the command's first word resolves to a file inside the allowed roots, as a `~`-relative display path.
- **File bodies and settings values**: instruction, skill, subagent, command, rule, and settings file contents are never sent. Only frontmatter descriptions (capped at 200 characters), structural metadata, and evidence-backed relationships are returned.
- **Out-of-root paths**: `@path` imports that resolve outside the allowed roots are recorded in `unresolved` without calling `stat` or opening the target. Read-only roots are scanned for skills only.
- **Limits**: general file reads are capped at 256 KiB per file. `~/.claude.json` is the one named exception and is read up to 32 MiB (only for MCP server names and transports); if it is over that cap, unreadable, or invalid JSON, it appears as a `settings` node (`not-read`, `unreadable`, or `invalid`) with a reason and a warning. Discovery stops at 4000 nodes or about 3 s of walking (keeping global items, then shared items, then project items in path order) and sets `partial: true` with a warning.
