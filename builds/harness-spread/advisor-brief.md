# Advisory brief: an allow list for ~/.gemini

## THE ASK
Cris wants ACS (Agent Config Studio) to keep every tool's secrets out of ~/.gemini. PR #145 (merged as
dd6c926) made ~/.gemini an editable built-in root so ACS can manage agy's (Antigravity CLI's) GEMINI.md.
Security finding s2 (LOW 7/100) says other Google tools share that folder and their secrets are not
blocked. Cris said yes in principle to an allow list for ~/.gemini; this consult decides its shape before
anyone builds it, as part of PR 2.

## WHAT WE KNOW
- lib/paths.js isDenied(abs): DENY_EXACT (lowercased exact paths; includes ~/.gemini/config/mcp_config.json),
  then DENY_SEGMENTS (any path segment named .git, node_modules, .credentials.json, auth.json,
  antigravity-cli). credentialIds() is a stat-only (dev, ino) set for named credential files.
- Gemini CLI keeps oauth_creds.json, .env, settings.json (MCP env and headers), mcp-oauth-tokens.json and
  google_accounts.json in ~/.gemini; the Antigravity IDE keeps ~/.gemini/antigravity/. None are denied.
  Unverified on this machine: only config/ and antigravity-cli/ exist here.
- Consumers of isDenied/isCredential: resolveSafe, assertWritable, openUserFile, readUserText,
  readContained (lib/paths.js); lib/registry.js listing; lib/assist-files.js manifest; lib/history.js
  snapshots; GET/PUT /api/file, search, history routes in server.js; delete (lib/mutate.js assertDeletable,
  shared with lib/batch-delete.js since #145).
- The PR #145 fix check found the deny check compares spellings: a case-different symlink target (x1)
  and a symlinked mcp_config.json inside a deleted folder (x2) slip past. Both are deferred into PR 2.
- What ACS needs in ~/.gemini: GEMINI.md (Model guide and review-gate block), config/skills.json and
  config/skills/** (PR 2 installs skills and rewrites ~/ paths in skills.json), and later
  config/hooks.json (PR 5, the agent guard).

## CURRENT DIRECTION
Inside ~/.gemini only, ACS refuses every path except an allow set: GEMINI.md, config/skills.json and
config/skills/**, with hooks.json added in PR 5. It is enforced inside isDenied(), so every consumer above
gets it, and it matches both the HOME spelling and the real path, case-insensitively. Other harness homes
stay on the deny list.

## DECISIONS IN PLAY
1. An allow list for this one root, or a longer deny list?
2. Where it lives so that every consumer and every spelling (symlinked HOME, real path, macOS case) gets
   it, and whether x1 and x2 should be solved by the same mechanism (compare by identity or real path).
3. Scope: ~/.gemini only now, or ~/.codex and ~/.cursor too?
4. Traps: the folders ACS must still stat or walk (~/.gemini itself, ~/.gemini/config), the registry
   listing, delete of ~/.gemini/config/skills/<x>, the skills.json rewrite, PR 5's hooks.json.

## READ FIRST
- /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-harness-spread/lib/paths.js
- /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-harness-spread/lib/roots.js
- /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-harness-spread/lib/mutate.js
- /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-harness-spread/lib/registry.js
- /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-harness-spread/builds/harness-spread/plan.md

Hard limits: no new UI; no change to the review gate or the agent guard in this work.
