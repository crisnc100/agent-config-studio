# Brief: model-id --pick refreshes a stale usage snapshot

Worktree: /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-usage-auto-refresh (branch usage-auto-refresh, off main @ efcc89d). Work only here.

## Goal (what must be true when you are done)
`model-id --pick builder --json` applies the builder usage reserve even when nobody has opened the ACS Usage page in the last hour:
1. When the cached usage snapshot (~/.agent-config-studio/usage-snapshot.json) is missing or older than the 1-hour limit, and the pick would read usage, model-id first takes a fresh reading itself, with a short timeout (suggestion: 20 s), then picks from the fresh snapshot.
2. When the snapshot is fresh, nothing new happens (no refresh, no extra delay).
3. When the refresh fails or times out, the pick still completes exactly as today (builders "unknown", reserve not applied), and the JSON output says so plainly: that a refresh was tried, that it failed, and why. A successful refresh is also visible in the JSON. Suggestion: one top-level field such as `"usageRefresh": {"attempted": true, "fresh": false, "error": "..."}`, absent when no refresh was needed.
4. It works from the INSTALLED copy (`~/.agent-config-studio/resolver/`, made by `acs install-model-id` = `bin/model-id.mjs --install`), not only from a checkout. Today the installed resolver contains only bin/{agent-install,agent,ask-model,model-id}.mjs and lib/{agent,models,paths,roles,roots}.js plus roles.default.json; the usage reader (bin/usage.mjs, lib/usage/*) is NOT installed.

Suggested approach (a suggestion; say before building if you see a problem with it): at install time record the source checkout's absolute path in the resolver folder; at pick time, if stale, spawn `process.execPath <checkout>/bin/usage.mjs --json` with a fixed argv, stdio ignored, the same way lib/usage/refresh.js does, then reread the snapshot. If the recorded checkout is gone, that is a failed refresh with a clear reason. Copying the whole usage reader into the resolver is the alternative; if you think it is needed, stop and come back before doing it.

## Read first (what the orchestrator already knows)
- lib/roles.js:520 `USAGE_MAX_AGE = 60*60*1000`; :525 reads the snapshot; :565 `builderUsage`; :676 snapshot is read lazily inside the pick. That laziness is the "would read usage" signal.
- bin/model-id.mjs:258 `pickCli`; :352 dispatch; the `--install` path copies resolver files.
- lib/usage/refresh.js: the only sanctioned spawn of the usage reader. It uses process.execPath, a fixed argv, ignored stdio and a SIGKILL timeout, so the Claude OAuth token never enters the caller's process. tests/guards.mjs enforces this statically (see its lines ~13-35). Any new spawn must keep those properties and pass the guards, or update guards deliberately with the reason. Never weaken a guard to pass.
- The repo's gate is `./verify.sh` → `node tests/run.mjs --local`. tests/SUITE lists every test file with its lane; a new test file must be added there (tests/suite-coverage.mjs fails otherwise). RUNBOOK.md "Testing" explains lanes.
- Existing tests: tests/roles-pick.mjs (pick + reserve, uses temp dirs) and tests/usage-refresh.mjs.
- Observed today: the snapshot was stale, so every builder came back "unknown" and the 25% reserve was ignored silently. That is the bug this fixes.

## Off limits
- Do not change how usage is read or rendered (lib/usage/*), the server's POST /api/usage/refresh, the pick's random/ordered logic, the reserve math, or roles.json defaults.
- Do not touch the real home: never run `acs install-model-id` or the real usage reader in tests. Tests use a temp HOME and a fake reader script that writes a snapshot (or fails, or hangs, to test the timeout).
- Do not edit review-gate files, packs, or any agent instruction file (CLAUDE.md, AGENTS.md).
- No push, no PR, no reviews, no other model's CLI.

## Work test-first
Write tests/model-id-refresh.mjs first covering: stale → refresh → reserve applied from the fresh snapshot; fresh → no refresh; missing snapshot → refresh; reader fails → pick completes, JSON reports the failure; reader hangs → killed at the timeout, pick completes, JSON reports the timeout; installed layout with the recorded checkout missing → clear failure reason. Add it to tests/SUITE in the right lane.

## Checks to run (exactly these)
- node tests/model-id-refresh.mjs
- node tests/roles-pick.mjs
- node tests/usage-refresh.mjs
- node tests/run.mjs guards

Run them in the foreground and wait for them to finish. Never end your turn waiting on a background job.

## Commit
One commit at the end, exactly:
- git add -A
- git commit -m "model-id --pick refreshes a stale usage snapshot before picking"

## When to stop and come back
- If the fix needs new decision logic beyond "stale or missing → refresh once, then pick as today" (for example a new rule about which seats to refresh, or retry or backoff policy), stop and propose it instead of building it.
- If the guards cannot be satisfied without loosening one, stop and explain.
- If you would need to copy the usage reader into the installed resolver, stop and explain the trade-off.

## Report
What changed (files), the test results, the JSON field you added with one example each for fresh, refreshed and failed, and the sibling check below.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
