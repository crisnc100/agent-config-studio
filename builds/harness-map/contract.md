# Harness map graph contract, version 1

Frozen at planning. PR1 produces it, PR2 and PR3 consume it. A change to any field below goes through the orchestrator, which updates this file and tells every builder before either side codes against it. Representative payloads live in `tests/fixtures/harness-map/*.json`. PR1's tests check that each fixture passes `validateMap`. They also build temp HOMEs with the same setups as `custom.json` and `mixed.json` and compare the backend's output with the fixture on a projection that ignores machine-specific values: node kind, label, environment, scope and status; edge kind and certainty, with the endpoints' kind and label. The fixtures then show what the backend really emits.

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

- `id`: `claude`, `codex`, `cursor`, `agy`, `grok`, `t3`, or `custom:<key>` for a custom CLI from `harnesses.json` (`custom: true`). The prefix keeps a custom CLI named like a built-in from colliding with it.
- `status`:
  - `present`: its home folder exists.
  - `absent`: its home folder does not exist (ENOENT). This includes a custom CLI whose home is gone.
  - `unreadable`: the home folder could not be read for another reason, given in `reason`.
  - `not-read`: ACS has no reader for this environment and did not look. This is T3 Code in v1, with a `reason` saying the agents it runs appear under their own harness.
- `nodeId`: the environment's node, or `null` when `absent` or `not-read`. Those environments appear here so the UI can say "not set up" or "not read", and get no node.

### Project

```json
{ "id": "project:3f2a9c1b0d4e5f60", "label": "web-app", "display": "~/code/web-app", "repo": "repo:7c1d0e2f3a4b5c6d" }
```

- A folder inside the allowed roots that holds a repo or harness folder.
- `id`: `project:` plus the first 16 hex characters of `sha256('project\0' + path)`.
- `repo`: the same value for every worktree and checkout of one repository, from its git common directory (`repo:` plus the hash of that directory's path), or `null` when it is not a git repo. The UI groups projects that share a `repo`.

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

- **`id`**: unique in the response and the same across runs and restarts for the same item. Adding or removing an unrelated item never changes another item's id.
  - Files and folders: `<kind>:` plus 16 hex characters of `sha256(kind + '\0' + environment + '\0' + path)`, where `path` is the absolute path as discovered (not the realpath). Two names for one file are two nodes joined by `same-as` (skills) or `imports` (instructions).
  - Environments: `env:<id>`.
  - Roles: `role:<name>`.
  - Packs: `pack:<id>`.
  - MCP servers: `mcp-server:` plus the hash of `environment + '\0' + the path of the file that declares it + '\0' + name`.
  - Hooks declared inside a settings file: the hash of `settings path + '\0' + event + '\0' + matcher + '\0' + sha256(command)`. Identical repeats get `-2`, `-3` in file order. The command only feeds the hash and is never sent.
  - Never a reversible encoding of a path.
- **`kind`**: one of `environment`, `instructions`, `skill`, `subagent`, `command`, `hook`, `mcp-server`, `rule`, `settings`, `role`, `pack`.
- **`environment`**: the environment id the item belongs to, or `null` for shared items: roles, packs, a skill folder several harnesses read, or a project instruction file several harnesses read (a project `AGENTS.md`). A shared file gets one `loads` or `offers` edge from each *present* environment that reads it, and no edge when none is present; the node still appears.
- **`scope`**: `global` (a harness home), `project` (inside a project, `projectId` set), `plugin` (from an enabled plugin) or `shared` (ACS roles and packs).
- **`status`**:
  - `ok`.
  - `missing`: an expected file that does not exist (ENOENT). "Expected" is only:
    - a present built-in harness's global instruction file from `HARNESSES`;
    - a custom CLI's configured instruction file.
    - Nothing else becomes a missing node. A reference to an absent file goes to `unresolved`.
  - `unreadable`: it exists, or ACS could not tell, and reading failed. Causes: permission, not a regular file, a folder that could not be listed. A folder becomes one node of the item kind with the folder's display path as label and `sublabel: "Folder"`.
  - `not-read`: deliberately not read, and not a problem. Causes: may hold credentials, over the size cap, or outside the allowed roots. The UI shows it without a warning badge.
  - `invalid`: read, but its content could not be parsed (bad frontmatter, bad JSON or TOML).
  - `reason` is required for every status but `ok`, one plain sentence of at most 200 characters.
- **`source`**:
  - `display`: a `~`-relative path, or `null` for items with no file. A role's display is `~/.agent-config-studio/roles.json` when that file exists, else `null`. A pack's display is `null`.
  - `path`: absolute, and only when the path is inside the allowed roots and passes the same containment check the file editor uses; otherwise `null`.
  - `line`: the line the item is declared on inside a larger file (a hook in `settings.json`), else `null`.
- **`open`**: where the existing editors open it, or `null` when no editor can.
  - `{ "view": "file", "path": <abs> }`, which the UI opens as `#file=<encoded path>`. The path is always a file the registry lists, never a folder: a skill opens its `SKILL.md`, a subagent its `.md` file.
  - `{ "view": "role", "name": <role> }`, which opens as `#models&role=<name>`.
  - `{ "view": "pack", "id": <pack id> }`, which opens as `#packs/<id>`.
  - `{ "view": "tools", "tab": "skills" | "agents" | "mcp" }`.
- **`facts`**: only these keys, each optional; anything not listed here is never sent.
  - `description`: from frontmatter or the first heading, at most 200 characters.
- Length caps (limits, not a `facts` key): `label` and `sublabel` at most 120 characters, `matcher` at most 120, `evidence.note` at most 200, each `warnings` entry at most 200. Longer text is cut with `…`.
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
| `configures` | environment → settings / rule | explicit (global), conditional (project) | a settings or rules file the harness reads |
| `references` | instructions / skill / subagent / command → skill / subagent / command / instructions | conditional | the text names it (a `/name` invocation or a path) and it applies when that text is followed |
| `uses-role` | instructions / skill / pack → role | explicit | a `model-id --role <name>` line, or a pack workflow step's role |
| `installs` | pack → skill / instructions / hook / settings | explicit | the pack's install state names this file |
| `same-as` | skill → skill | explicit | the same skill bundle in two places (copy, symlink or a pair of the same name) |

- Reference matching rules (PR1 tests each negative case):
  - `/name` counts only as a whole token: start of line, whitespace, `(` or a backtick before it; whitespace, punctuation or end after it. It never counts inside a path or URL (`a/build`, `https://x/build`, `./build`).
  - It resolves to a skill or command of the same environment in the same project first, then the same environment's global items, then shared items. It never resolves across environments. A `/name` with no match is not reported, since most slash words are not skills.
  - `model-id --role <name>` counts only for a literal name (`[a-z][a-z0-9-]*`), never a placeholder (`<role>`, `$ROLE`, `${…}`). A literal with no role becomes an `unresolved` role reference.
  - `@path` imports count in instruction files only. They must contain `/` or end in a file extension, and sit outside code spans and fences. One that resolves outside the allowed roots is `unresolved` with no read or stat. One that does not exist is `unresolved`.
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

- Contents are read only through the containment helpers (`readUserText`/`openUserFile`), bounded at 256 KiB per file, and only the fields above leave the server.
- Where reads may happen:
  - Instruction, settings, hook, subagent and command bodies: the built-in harness homes and the edit roots only.
  - Read-only roots: only skill files, as `lib/paths.js` already confines them.
  - One named exception: `~/.claude.json`, for MCP server names and transports (user scope, and project scope for projects inside the roots), as `GET /api/mcp` already does. Nothing else is taken from it.
- Caps: at most 4000 nodes and about 3 s of walking per request. Past either cap, discovery stops adding items in this order: global items, then shared items, then project items by project path. It sets `partial` and says where in `warnings`.
- Never sent: MCP command lines, URLs, args, env or headers; hook command lines beyond the resolved script display path; settings values; file bodies.
- Credential files and paths `isDenied` rejects are never opened. They may appear as `unreadable` with reason "not read: may hold credentials" when their existence matters to the map (for example a Cursor or Antigravity MCP config).
- No `child_process`, no network, no model calls, no writes. Never `detectHarnesses`, `packs.status` (it spawns git and shell commands for the push gate whatever `trust` is), or `listScenarios`. Packs come from `loadCatalog` and `readState` only.
- Role nodes come only from a `roles.json` the user has, or from a default role that something on the machine references (`sublabel: "Default role"`). With neither, there are no role nodes.
