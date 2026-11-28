THE ASK
Cris approved PR B: saved Random exclusions in ACS roles pick, visible/editable in Models → Roles, model-id --pick honors saved list and repeatable CLI --exclude adds to it. Configure actual builder Random+Neon exclusion through ACS only after B merges; no direct roles.json edits. PR A is the separate existing native denial-alias fix, currently running. We may overlap work, but must prove git merge-tree no conflicts before claiming independence. No live Neon calls; first named Neon task is human/delegate-named only, qualification0/5.

WHAT WE KNOW
Merged main1b05cc9 has builder pick modes ordered/random/Jev, optional design and reservePercent. lib/roles.js PICK_KEYS rejects exclude; pickBuilder already takes invocation exclude and filters shared eligible members before design/random/Jev. public/app.js builderPickFields/draft/save builds only old three fields. lib/roles-panel.js owns validated optimistic/history mutations and stale installed resolver refusal. bin/model-id.mjs passes invocation exclusions. Tests roles-pick, builder-settings and builder-settings-ui cover existing paths. Global installed CLI was old; we just installed ONLY exact merged main via bin/acs install-model-id and proved real roles bytes unchanged. No live config changed.

CURRENT DIRECTION
Read builds/builder-saved-exclusions/plan.md. Optional pick.exclude using existing list validation, saved+CLI union through existing shared filter; no role.use changes. UI follows existing form style, exposes automatic exclusions and keeps named membership. Missing/empty keeps existing behavior, Random remains equal chance; stale resolver guard preserved. No Neon hardcode, no counters, no picker redesign. No live configuration/installation of unmerged branch.

DECISIONS IN PLAY
1 Minimal correct schema and invalid-data behavior consistent with roles.js (known families, duplicates, role membership/references).
2 Ensure filter semantics also honor exclusions for design, ordered and Jev; determine whether extra design/exclude cross-validation is necessary or existing fallback is sufficient.
3 Smallest UI/edit/reset/describe/model-guide/reference changes needed so no writer drops exclude. Identify true integration points rather than an audit expansion.
4 Targeted tests plus headless UI proof and compatibility validation needed, with PR A overlap limited to separate tests/SUITE rows.

READ FIRST
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/builds/builder-saved-exclusions/plan.md
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/lib/roles.js
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/lib/roles-panel.js
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/bin/model-id.mjs
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/public/app.js
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/lib/describe.js
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/lib/models-panel.js
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/tests/roles-pick.mjs
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/tests/builder-settings.mjs
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-builder-saved-exclusions/tests/builder-settings-ui.mjs

Objective: give a scope verdict and concrete minimal deltas; no edits. Constraint: no source edits, models/agy calls, GUI, live config, installs, network or pushes. Validation: inspect existing schema/write routes/tests as needed, no broad suite. Stop: return verdict, evidence-backed deltas, and only genuinely undecidable human questions, preferably none because scope is explicit.
