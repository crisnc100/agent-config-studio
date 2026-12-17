# Advisor brief — usage-aware cross-vendor picks

## THE ASK
Cristian wants model picks for building, code review, /build's Grade and the security pass to be automatic, take seconds, use subscription quota as fully as possible, and stay cross-vendor by default without ever blocking. His six rules are settled (see plan.md "Outcome"); do not re-argue them. He explicitly does not want this over-engineered: no new UI, no approval steps, no retries or waiting for resets.

## WHAT WE KNOW
- Usage judgment lives in lib/roles.js `builderUsage` (~line 565), used only by `pickBuilder` when `roles.builder.pick.reservePercent` is set. It ignores `resetsAt` beyond "window still current", and ignores Claude `weekly_scoped` windows (labels like "Weekly (Fable)"; no structured model field in the snapshot).
- `pick` is builder-only in the roles schema (checkRoles, roleFields, roles-panel setRole, packs.js role op).
- The review gate (packs/review-gate/runtime/review.mjs) is standalone; it reads roles through `model-id --role <r> --json`. `selectReviewer` ~1242-1455: crossFamily prefer filters out the author's vendor only when REVIEW_AUTHOR resolves; unset → a note, no filter. Security (`securityMembers` ~3803) orders the role's members with a vendor other than the code reviewer's first.
- /build's Grade (packs/build/skills/{claude,codex}/build/SKILL.md ~55, ~186-200) uses the judge role's first family, and on a vendor clash swaps to the advisor role's second opinion, which is unset.
- The frozen test packs/review-gate/tests/review.test.mjs (changes need Cristian's yes) runs real reviews without REVIEW_AUTHOR only with REVIEW_REVIEWER, REVIEW_PICK or a config pick, and its model-id stub answers `--pick` with non-JSON.
- The user's real config: reviewer role fable, astra, neon, opus; judge sol, opus, neon; security mythos, astra; review-config pick unset, no routing.

## CURRENT DIRECTION
plan.md in this folder. In short: one usage function in lib/roles.js with the reset window; `pick` allowed on every role (non-builder: reservePercent and reserveResetDays only); a `model-id --pick <role> --json --author <f>` walk for non-builder roles; the gate reads that output's per-member usage and walks its own pool; refuse on missing author only on the automatic pick path; security drops vendor ordering; the Grade calls the new pick and ask-model --family.

## DECISIONS IN PLAY
1. Is allowing `pick: {reservePercent, reserveResetDays}` on every role the smallest honest way to give security its 5% reserve and keep the reset window "one setting beside pick.reservePercent"? Or is there a smaller shape (e.g. reset window only on builder.pick and read for every role; security reserve some other way)?
2. Is the gate's approach (one extra `model-id --pick <role> --json` call for usage, own walk over its PATH-filtered pool, fail open to "usable") right, or should the gate defer the whole choice to model-id?
3. Rule 4 limited to the automatic pick path (explicit picks keep the note) — acceptable reading, given the frozen test?
4. Matching Claude `weekly_scoped` windows by label "Weekly (<Family>)" for mythos/fable — worth it, or out of scope?
5. Anything in the plan that is over-built for what Cristian asked.

## READ FIRST
- builds/usage-aware-cross-vendor/plan.md
- lib/roles.js lines 100-140, 520-710
- packs/review-gate/runtime/review.mjs lines 1239-1455, 3800-3830
- packs/build/skills/claude/build/SKILL.md lines 45-60, 175-215
- lib/usage/claude.js lines 100-130
