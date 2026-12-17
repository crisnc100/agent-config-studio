# Usage-aware, cross-vendor picks for review, Grade and security

One PR: the resolver, the gate and the skill text only work together (the gate and the Grade read the resolver's new output).

## Outcome (Cristian, 2026-12-17; settled)

1. A vendor is usable unless exhausted, or below the role's reserve while its window resets more than N days away (N = 2 by default, one setting beside `pick.reservePercent`). Within N days of a reset there is no reserve.
2. Code review walks the `reviewer` role in order, skipping the builder's vendor and unusable vendors; first hit wins. The /build Grade does the same over the `judge` role, replacing the "judge first, else advisor second opinion" swap.
3. No other vendor usable: same vendor at once, said in the reviewer line and `--summary` ("same vendor: other vendors out of usage"). Never block, never wait.
4. REVIEW_AUTHOR unset on an automatic pick: refuse fast, one line naming `set REVIEW_AUTHOR=<builder family>`.
5. Security role (mythos, astra) is exempt from cross-vendor; mythos until about 5% left (role reserve 5%, still subject to rule 1's reset window), then astra.
6. The judge walk never prefers neon ahead of sol/opus.

## Design

### lib/roles.js (the one place usage is judged)
- `pick` becomes allowed on every role. On a non-builder role it may hold only `reservePercent` and `reserveResetDays`; the builder's pick also gains `reserveResetDays`. Default `reserveResetDays` 2. No reserve set = 0 (exhaustion only).
- `builderUsage` → `familyUsage(member, snapshot, {reserve, resetDays}, ctx)`:
  - Windows: as today (Claude: `session`, `weekly_all`), plus a Claude `weekly_scoped` window whose label is `Weekly (<Family>)` for this family (case-insensitive) so mythos' and fable's own limits count. Unmatched scoped windows stay ignored.
  - Any window at 100% → limited (exhausted), whatever the reset.
  - Any window above `100 - reserve` used whose reset is more than `resetDays` away → limited (below reserve).
  - Else available; a reason says when the reserve was lifted by a near reset.
  - Unknown usage (no/stale snapshot, ambiguous seat) stays "unknown" = usable, as today.
- Snapshot read + refresh factored out of `pickBuilder` so non-builder picks share it.
- New `pickRole(name, {author, exclude, home, now, env, refreshUsage})` for non-builder roles: members in role order, paused and excluded ones out; vendor = CLI vendor of the id (`claude`/`codex`/`agy`/`grok`); author resolves (family → id → vendor, or a bare vendor name).
  - first usable member on another vendor → `{family,id,effort, sameVendor:false, why}`
  - else first usable member (same vendor) → `sameVendor:true, why:"same vendor: other vendors out of usage"`
  - else first member → `why:"every member is out of usage — using role order"` (never block)
  - no author → no vendor skip (security, crossFamily off)
  - output also carries `usage: [{family, status, remainingPercent, reason}]` for every member.
- `model-id --pick <role> --json [--author <family|vendor>] [--exclude <family>]…`: builder unchanged; any other role uses `pickRole`.
- `guideText`: the builder line mentions the reset window.

### Review gate (packs/review-gate/runtime/review.mjs)
- `loadPool(role)` additionally asks `model-id --pick <role> --json` once for the `usage` list. Any failure (old resolver, stub, non-JSON) = every member unknown = usable; one ℹ note at most.
- `selectReviewer`, automatic path (no explicit reviewer, model pin, force hit, routing, or explicit pick):
  - crossFamily prefer and author unset or unresolvable, not `--show-config`: stop in one line, `REVIEW_AUTHOR is not set … Fix: set REVIEW_AUTHOR=<builder family> and re-run`. Explicit picks (REVIEW_PICK/config pick, classifier) keep today's note (the frozen review.test.mjs runs those without an author).
  - candidates = usable members on another vendor; else usable same-vendor members with `crossWhy = "same vendor: other vendors out of usage (author X is V)"` and `sameVendor` recorded; else all members with a note. "every pool member is V" (no other vendor in the role at all) stays as today.
  - crossFamily off: candidates = usable members, else all.
  - Explicit reviewer, model pin, force rules, routing, named pick: unchanged, no usage filter.
- Review and fix-check log records carry `sameVendor: "other vendors out of usage"` when that fallback chose; the `--summary`/close `Reviewer:` line appends ` — same vendor: other vendors out of usage`.
- `securityMembers`: no vendor reordering against the code reviewer or author any more; role order with usable members first, then limited ones (they stay as the run-time fallback list). Pinned REVIEW_SECURITY_REVIEWER unchanged.

### /build skill (claude + codex)
- Grade: `model-id --pick judge --json --author "$BUILDER_FAMILY"` (no `--author` when crossFamily is off; `--exclude neon` when Neon orchestrated), then `ask-model --family "$family" --effort "$effort" … --schema …`. The advisor-second-opinion swap and its exit-64 paragraph go. The Judge handoff names the grader and, when `sameVendor`, why.

### Docs
- review-gate instructions, code-review / pr-review / security-check skill text (both vendors), packs/README, docs/guide.md, review-config.example.json, public/workflow.js copy where it states the prefer rule: what prefer does now (rules 2–4), still never a blocker; security is exempt.

### Out of scope
Advisor role, merge policy, push gate, waive flow, hooks, any UI beyond copy, waiting/retrying for resets, the user's real roles.json (the architect adds `"pick":{"reservePercent":5}` to the security role, a one-line edit).

## Checks
- tests/roles-pick.mjs, roles-unit.mjs, roles-security.mjs, roles.mjs, model-id-refresh.mjs, build-builder-skill.mjs, packs-review-settings.mjs, builder-settings.mjs
- packs/review-gate/tests: review.test.mjs (frozen, must pass unchanged), review.routing, review.security, review.skills, review.packs, review.agy and any that run automatic reviews
- close: ./verify.sh

## Changes after the advisor read (Fable, 2026-12-17; advisor-brief.md)
Adopted:
- `pick` on non-builder roles survives an ACS save: `setRole` (lib/roles-panel.js ~273) and the proposal path (lib/describe.js ~164) keep a role's stored `pick` for every role, not only the builder. One shared checker for the two reserve fields.
- Claude scoped windows: `shapeUsage` (lib/usage/claude.js) adds `model` from `scope.model.display_name`; roles.js matches `weekly_scoped` windows whose `model` equals the family (case-insensitive). No label parsing. This deliberately reverses tests/roles-pick.mjs:242 ("Claude model-scoped labels … cannot exclude a builder") for a scoped window naming that family; the test change goes in its own commit. Mythos has no scoped window today, so it is judged on session + weekly_all until one appears.
- The gate asks model-id for usage only where it walks: the automatic reviewer branch and `securityMembers`, never in `loadPool` (explicit reviewers, Grade logging, disputes, evals stay usage-free). Those calls set `MODEL_ID_USAGE_REFRESH_TIMEOUT_MS=5000` in the child env.
- Rule 4 scope: refuse on missing/unresolvable author whenever the pick is automatic: no pick set, `first` or `rotate` (from env or config). Named-family picks, classifier picks, explicit reviewers, model pins, force hits and routing keep today's behavior. `--show-config` never refuses. Fix checks go through the same path, so every documented review, slice and fix-check command line carries REVIEW_AUTHOR.
- `pickRole`'s author is a family only; an unknown family is an error (model-id exits 2). No bare vendor names.
- Security-only mode (`--security-only`, ~4041-4050) drops its author lookup and "the author" wording: security no longer orders by vendor.
- Grade: the variable is `$BUILDER` (SKILL.md ~119). On ask-model exit 3 or 4, re-run the pick once with `--exclude "$family"` and grade with that; say which ran.
- Judge walk reading of rule 6: keep the role order sol, opus, neon; when Opus built and Codex is out of usage, Neon grades (another vendor). `--exclude neon` when Neon orchestrated.

Not built here (to the architect):
- Codex usage is "unknown" on this machine: the only Codex seat is ~/.codex-seats/codex-prolite, which `usageSeats` does not match (and with CODEX_HOME set, the credential stat check fails). Unknown = usable, so Codex picks are not usage-aware until that is fixed. Separate bug.
- A code reviewer that runs out mid-review fails the review; moving once to the next candidate on a quota error would need Cristian's yes (he ruled out retries).
- Rollout: install the new resolver (`acs install-model-id`) before adding `"pick":{"reservePercent":5}` to the security role in roles.json; the old resolver refuses `pick` on a non-builder role and every role stops resolving.
