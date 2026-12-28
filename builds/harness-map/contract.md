# Harness map graph contract, version 1

Frozen at planning. PR1 produces it, PR2 and PR3 consume it. A change to any field below goes through the orchestrator, which updates this file and tells every builder before either side codes against it. Representative payloads live in `tests/fixtures/harness-map/*.json`; PR1's tests check that each fixture passes the validator, so the fixtures cannot drift from what the backend emits.

## Route

`GET /api/harness/map` (same-origin check like the other Harness routes). No query parameters in v1: filtering by environment or project happens in the browser. Reads only; never spawns a process, never calls a model, never writes.

## Response

```json
{
  "version": 1,
  "generatedAt": "2026-12-28T12:00:00.000Z",
  "partial": false,
  "environments": [Environment],
  "projects": [Project],
  "nodes": [Node],
  "edges": [Edge],
  "coverage": [Coverage],
  "warnings": ["string"]
}
```

`partial` is true when a walk budget or the node cap stopped discovery early; `warnings` then says where. Arrays are always present, possibly empty. Order is deterministic for the same setup: environments in the fixed order below then custom CLIs by id, nodes sorted by `id`, edges sorted by `id`.

### Environment

```json
{ "id": "claude", "label": "Claude Code", "status": "present", "reason": null, "custom": false, "nodeId": "env:claude" }
```

- `id`: `claude`, `codex`, `cursor`, `agy`, `grok`, `t3`, or a custom CLI id from `harnesses.json` (`custom: true`).
- `status`:
  - `present`: its home folder exists.
  - `absent`: its home folder does not exist (ENOENT).
  - `unreadable`: the home folder could not be read for another reason, given in `reason`.
- `nodeId`: the environment's node, or `null` when `absent`. Absent environments appear here so the UI can say "not set up", and get no node.

### Project

```json
{ "id": "project:3f2a9c1b0d4e5f60", "label": "web-app", "display": "~/code/web-app" }
```

A folder inside the allowed roots that holds a repo or harness folder. Ids are `project:` plus the first 16 hex characters of `sha256('project\0' + realpath)`.

### Node

```json
{
  "id": "skill:9a0c4e1f2b3d4a5b",
  "kind": "skill",
  "label": "test-helper",
  "sublabel": "Custom skill",
  "environment": "claude",
  "scope": "global",
  "projectId": null,
  "status": "ok",
  "reason": null,
  "source": { "display": "~/.claude/skills/test-helper/SKILL.md", "path": "/home/dev/.claude/skills/test-helper/SKILL.md", "line": null },
  "open": { "view": "file", "path": "/home/dev/.claude/skills/test-helper/SKILL.md" },
  "facts": { "description": "Runs the project's focused checks." },
  "unresolved": []
}
```

- **`id`**: stable across restarts and machines-independent in form.
  - Files and folders: `<kind>:` plus 16 hex characters of `sha256(kind + '\0' + environment + '\0' + realpath)`.
  - Environments: `env:<id>`.
  - Roles: `role:<name>`.
  - Packs: `pack:<id>`.
  - MCP servers: `mcp-server:` plus the hash of `environment + '\0' + scope + '\0' + name`.
  - Hooks declared inside a settings file: the hash of `settings realpath + '\0' + event + '\0' + index`.
  - Never a reversible encoding of a path.
- **`kind`**: one of `environment`, `instructions`, `skill`, `subagent`, `command`, `hook`, `mcp-server`, `rule`, `settings`, `role`, `pack`.
- **`environment`**: the environment id the item belongs to, or `null` for shared items (roles, packs, a skill folder several harnesses read).
- **`scope`**: `global` (a harness home), `project` (inside a project, `projectId` set), `plugin` (from an enabled plugin) or `shared` (ACS roles and packs).
- **`status`**:
  - `ok`.
  - `missing`: a configured or expected file that does not exist (ENOENT).
  - `unreadable`: it exists but could not be read: permission, not a regular file, denied as a possible credential, too large, or not read by design. `reason` says which, in plain words.
  - `invalid`: read, but its content could not be parsed (bad frontmatter, bad JSON or TOML).
  - `reason` is required for every status but `ok`.
- **`source`**:
  - `display`: a `~`-relative path, or `null` for items with no file (roles, packs).
  - `path`: absolute, and only when the path is inside the allowed roots and passes the same containment check the file editor uses; otherwise `null`.
  - `line`: the line the item is declared on inside a larger file (a hook in `settings.json`), else `null`.
- **`open`**: where the existing editors open it, or `null` when no editor can.
  - `{ "view": "file", "path": <abs> }`, which the UI opens as `#file=<encoded path>`.
  - `{ "view": "role", "name": <role> }`, which opens as `#models&role=<name>`.
  - `{ "view": "pack", "id": <pack id> }`, which opens as `#packs/<id>`.
  - `{ "view": "tools", "tab": "skills" | "agents" | "mcp" }`.
- **`facts`**: only these keys, each optional; anything not listed here is never sent.
  - `description`: from frontmatter or the first heading, at most 200 characters.
  - `members`: a role's lineup, `[{ "family", "model", "effort" }]`.
  - `version`: pack checkout version.
  - `installedVersion`: pack installed version.
  - `transport`: MCP `stdio`, `http` or `sse`.
  - `event`, `matcher`: a hook's trigger.
  - `script`: a hook's script as a `~`-relative display path, only when the command's first word resolves to a file inside the allowed roots.
  - `count`: for a folder-level node.
  - `harnessLabel`.
- **`unresolved`**: references this node makes that point at nothing ACS could find.
  - Shape: `[{ "label": "/deploy-preview", "kind": "skill" | "instructions" | "role" | "script", "evidence": { "display": <path>, "line": <n> } }]`.
  - They are never turned into nodes.

### Edge

```json
{
  "id": "offers:env:claude>skill:9a0c4e1f2b3d4a5b",
  "from": "env:claude",
  "to": "skill:9a0c4e1f2b3d4a5b",
  "kind": "offers",
  "certainty": "conditional",
  "evidence": { "display": "~/.claude/skills/test-helper/SKILL.md", "line": null, "note": "Claude Code lists skills in ~/.claude/skills and loads one when it applies" }
}
```

- `id`: `<kind>:<from>><to>`; at most one edge per kind and pair.
- Both `from` and `to` name nodes in the same response.
- `kind`, with its certainty:

| kind | from → to | certainty | meaning |
|---|---|---|---|
| `loads` | environment → instructions | explicit (global), conditional (project: only in sessions in that project) | the harness reads this file into every session in scope |
| `imports` | instructions → instructions | explicit | an `@path` import, or an alias or symlink of the same file |
| `offers` | environment → skill / command | conditional | available, used on demand |
| `delegates` | environment → subagent | conditional | a subagent the main session can hand work to |
| `triggers` | environment → hook | conditional | runs on its event when the matcher applies |
| `connects` | environment → mcp-server | explicit | configured server whose tools the harness gets |
| `configures` | environment → settings / rule | explicit | a settings or rules file the harness reads |
| `references` | instructions / skill / subagent / command → skill / subagent / command / instructions | conditional | the text names it (a `/name` invocation or a path) and it applies when that text is followed |
| `uses-role` | instructions / skill / pack → role | explicit | a `model-id --role <name>` line, or a pack workflow step's role |
| `installs` | pack → skill / instructions / hook / settings | explicit | the pack's install state names this file |
| `same-as` | skill → skill | explicit | the same skill bundle in two places (copy, symlink or a pair of the same name) |

- **`certainty`**:
  - `explicit`: a file states the relation and it holds whenever its source is in effect.
  - `conditional`: it holds only on demand, on an event or in a project.
  - Nothing is inferred by a model or a heuristic beyond the matching rules in the table.
- **`evidence`**: required. `display` is where the relation is stated, `line` the line when one line states it, and `note` one short plain sentence.

### Coverage

```json
{ "environment": "codex", "kind": "subagent", "level": "not-read", "note": "ACS has no reader for Codex subagents yet" }
```

- One row per environment and kind that the UI should explain.
- `level`:
  - `read`: ACS reads these.
  - `partial`: some of these, and `note` says which.
  - `not-read`: ACS has no reader, or reads none by design.
- The rows describe the code as shipped, never an aspiration. The UI shows them so "nothing here" never reads as "you have none" when ACS simply does not look.

## Privacy and safety rules (backend)

- Contents are read only through the containment helpers (`readUserText`/`openUserFile`), only inside the allowed roots, bounded (≤ 256 KiB per file, a node cap with `partial`), and only the fields above leave the server.
- Never sent: MCP command lines, URLs, args, env or headers; hook command lines beyond the resolved script display path; settings values; file bodies.
- Credential files and paths `isDenied` rejects are never opened. They may appear as `unreadable` with reason "not read: may hold credentials" when their existence matters to the map (for example a Cursor or Antigravity MCP config).
- No `child_process`, no network, no model calls, no writes. Not `detectHarnesses`, `packs.status({trust})` or `listScenarios`.
