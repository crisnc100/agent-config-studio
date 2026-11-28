# Save automatic builder exclusions

## Outcome

ACS Models → Roles saves and shows a builder pick exclude list; model-id --pick honors the saved list and unions repeatable per-call --exclude flags into it. Named role/model resolution stays available. After this PR merges, the orchestrator installs compatible merged tools and uses ACS to set Random with Neon excluded. No live configuration changes in this branch.

## Scope

One small PR B, separate from PR A's native refusal identity correction. Both start from main1b05cc9 in distinct wnew worktrees; if their open PRs overlap, require git merge-tree --write-tree on actual tips before claiming independence. No merge by agents.

## Direction

Use optional pick.exclude in the existing builder-only pick object. Validate as a unique list of known model families using existing family/list rules; absent/empty has existing behavior. Union saved + invocation exclusions before the shared eligible-candidate filter, so all automatic modes and the existing design preference respect the same eligible set. Uniform random remains uniform. Preserve CLI diagnostics and all existing flags. Do not remove families from role.use or pause accounts; named paths remain available. Retain schema/installed-resolver compatibility guards and normal ACS history/optimistic-write route. Models Roles editor uses existing form controls/styles to edit/show saved exclusions; preserve drafts, save/reload/reset and other role fields. Clear wording that exclusion affects automatic picks. Include the existing family-removal reference guard (including unset builder); Describe schema/prompt must know exclude; generated guide and collapsed UI hint name saved exclusions. No extra design/exclude cross-validation: existing eligible fallback is sufficient. Technical docs describe the saved policy accurately. No hard-coded Neon special-case or five-task counter in product code.

## Implementation boundary

Expected code: lib/roles.js, lib/models-panel.js, lib/describe.js and public/app.js; roles-panel and bin/model-id already carry pick/exclude correctly, add no code there unless evidence requires it. Extend existing roles-pick, builder-settings and builder-settings-ui tests (plus Describe only if needed), in separate test-only commits. No tests/SUITE change or new test file is needed, keeping PR A's suite registration separate. Schema permits known families outside the current lineup, empty lists and all-excluded policies; picker reports no eligible builder at selection time. Keep the existing CLI skip reason for CLI-only exclusions and name ACS for saved exclusions.

## Phases

1. Core: schema, candidate union/diagnostics, family references, Describe and generated guide, with targeted tests; commit and judge B1/B2 before UI builds on this data.
2. UI: existing checkbox pattern, drafts, summary and persistence roundtrip, with headless tests and docs; a fresh builder keeps the same family. Judge B3, then the single installed PR review/security and context/fix-check/close flow covers the finished tip. Both phases remain one PR.

## Acceptance criteria

B1 Schema/API: optional exclude list saves, reads, resets and preserves other fields; rejects malformed/unknown/duplicate data using existing conventions; stale installed resolver cannot silently receive unsupported settings. Exclusions remain separate from role membership and pause.
B2 Selection/CLI: saved exclusions and per-call --exclude union before selection; ordered/random/Jev and --design never select excluded members; no eligible builder is a clear failure; absent/empty list preserves behavior. Random gets exactly the remaining eligible count with equal mapping; named family/role resolution unchanged.
B3 UI: Models Roles loads saved exclusions, edits them with existing controls, round trips through ACS route, and does not silently discard on draft/repaint/reset. Headless DOM/browser validation only, no visible desktop/browser control.
B4 All relevant targeted tests and full registered suite pass; required installed PR review/security, one fix round, context pass and one fix check, close, push, CI green and needs-human. No merge, no live Neon calls or real role edits. Qualification0/5. Configuring actual Random+Neon exclusion waits for Cris to merge B.

## Out of scope

Native refusal logic/permission policy, Neon benchmark or named task, scheduler/weights/cycling, new model-fit rules, other UI redesign, direct roles.json edits, GUI automation, unmerged installation/live config.
