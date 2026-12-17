# Builder brief — usage-aware cross-vendor picks (opus, medium)

You are the builder. Work in this checkout, branch `co/usage-aware-cross-vendor` (already checked out; do not switch branches). Commit at each phase end; never push, open a PR, merge, or run reviews, grades or other models. Report to the orchestrator that briefed you.

Read `builds/usage-aware-cross-vendor/plan.md` in full first: its Outcome and Design sections, then "Changes after the advisor read", which override the Design section where they differ. That plan is the spec. Suggestions in it about *how* are suggestions: if you see a problem with one, say so before building it.

## DONE MEANS
Observable results, each covered by a test you add or run:
1. **Usage rule** (lib/roles.js). For a member with a fresh, matched snapshot reading:
   - any applicable window at 100% → `status: 'limited'` (exhausted), whatever its reset;
   - any applicable window with used > 100 − reserve and `resetsAt − now > reserveResetDays × 24h` → `limited` (below reserve);
   - a window over the reserve that resets within `reserveResetDays` → `available`, with a reason saying the reserve is lifted by the near reset;
   - otherwise `available`; unknown readings stay `unknown` (= usable) exactly as today.
   - `reserveResetDays` defaults to 2; reserve unset = 0 for non-builder roles. The builder path (`pickBuilder`, `model-id --pick builder`) keeps today's behavior except for the reset rule and scoped windows (only filters when `reservePercent` is set).
   - Claude applicable windows: `session`, `weekly_all`, and a `weekly_scoped` window whose new `model` field (from `shapeUsage`) equals the family name case-insensitively.
2. **Schema**: `pick` is valid on every role. Non-builder `pick` accepts only `reservePercent` (0–100) and `reserveResetDays` (finite number ≥ 0); the builder's pick also accepts `reserveResetDays`. An ACS save of any role (lib/roles-panel.js `setRole`, lib/describe.js proposal path, lib/packs.js role op) keeps that role's stored `pick`. The model guide line from `guideText` mentions the reset window when a reserve is set.
3. **`model-id --pick <role> --json [--author <family>] [--exclude <family>]…`** for any non-builder role prints `{role, family, id, effort, sameVendor, why, usage:[{family,status,remainingPercent?,reason}], skipped}`:
   - first member (role order, paused/excluded out) on a vendor other than the author's and not limited → `sameVendor:false`;
   - else first non-limited member → `sameVendor:true`, `why` contains `same vendor: other vendors out of usage`;
   - else the first member, `why` says every member is out of usage (never an error, never a wait);
   - no `--author` → no vendor skip; an unknown author family → exit 2 with a one-line error. Vendor = the CLI vendor of the model id (claude/codex/agy/grok, the gate's `vendorOf` notion), not the usage subscription.
   - The usage snapshot refresh is the same one `--pick builder` uses (`MODEL_ID_USAGE_REFRESH_TIMEOUT_MS` honored).
4. **Review gate** (packs/review-gate/runtime/review.mjs):
   - Automatic pick = no explicit reviewer/model pin, no force hit, no routing, and pick unset, `first` or `rotate`. On it, with crossFamily `prefer`: REVIEW_AUTHOR unset or unresolvable and not `--show-config` → exit non-zero before any reviewer CLI runs, stderr one line containing `set REVIEW_AUTHOR=<builder family>`. `--show-config` keeps today's "author unknown" note.
   - On it, candidates = usable members on another vendor; else usable same-vendor members (the `▶ reviewer` line's `why` contains `same vendor: other vendors out of usage`, and the review and fix-check log records carry `sameVendor: "other vendors out of usage"`); else all members, with a note. A role with no other vendor at all keeps today's "every pool member is …" wording. crossFamily `off`: usable members, else all. `rotate` operates over those candidates.
   - The close/`--summary` `Reviewer:` line appends ` — same vendor: other vendors out of usage` when the review record has `sameVendor`.
   - Usage comes from one `model-id --pick <role> --json` call (child env `MODEL_ID_USAGE_REFRESH_TIMEOUT_MS=5000`), made only on the automatic branch and in `securityMembers`. Any failure (non-zero, non-JSON, missing `usage`) = every member usable, at most one ℹ note.
   - `securityMembers`: role order, non-limited members first, limited ones after (kept as the run-time fallback list); no vendor ordering against the code reviewer or the author; `why` says so. `REVIEW_SECURITY_REVIEWER` pin unchanged. `--security-only` drops its author lookup and "the author" wording swap.
   - Explicit reviewer, model pin, force rules, routing, named-family and classifier picks: unchanged.
5. **/build skill** (packs/build/skills/claude/build/SKILL.md and packs/build/skills/codex/build/SKILL.md, same change in both): the grader swap and the advisor-second-opinion Grade command and its exit-64 paragraph are replaced by: `model-id --pick judge --json --author "$BUILDER"` (no `--author` when `CROSS_FAMILY` is off; `--exclude neon` when Neon orchestrated), then `ask-model --family "$family" --effort "$effort" --prompt-file … --schema …`; on ask-model exit 3 or 4, re-run the pick once adding `--exclude "$family"` and grade with that; the Judge handoff names the grader and, when `sameVendor`, why. The table row and the "Grader swap" paragraph describe this. Do not touch the advisor/Bounce commands.
6. **Docs and skill text** that describe crossFamily prefer or picks now say what prefer does (rules 2–4: walk the role, skip the builder's vendor and unusable vendors, same vendor at once when no other is usable and say so, missing REVIEW_AUTHOR refuses), still "never a blocker", security exempt and usage-ordered. Every documented review, slice and fix-check command line in the code-review and pr-review skills (claude + codex) sets `REVIEW_AUTHOR`. Places: packs/review-gate/instructions/review-gate.md, packs/review-gate/skills/{claude,codex}/{code-review,pr-review,security-check}/SKILL.md, packs/README.md, docs/guide.md, packs/review-gate/runtime/review-config.example.json, the crossFamily comment block in review.mjs (~408), and any public/*.js copy that states the prefer rule. Comments follow ~/.claude/CLAUDE.md "Comments and docs are deliberate": no narration, no history words.

## READ FIRST
- Spec: builds/usage-aware-cross-vendor/plan.md (orchestrator's plan, advisor-reviewed).
- Usage code: lib/roles.js ~520-710 (`builderUsage`, `pickBuilder`), schema ~40-180, `guideText` ~792-830; lib/usage/claude.js ~100-135 (`shapeUsage`); bin/model-id.mjs ~260-345 (refresh + `--pick`).
- Gate: review.mjs `selectReviewer` ~1239-1455, `loadPool` ~520, `securityMembers` ~3800-3830, `--security-only` ~4035-4055, review record ~5840, fix-check record ~4385, `closeLines` ~4504.
- Real config shape (do not edit these files): ~/.agent-config-studio/roles.json (reviewer fable, astra, neon, opus; judge sol, opus, neon; security mythos, astra; builder pick reservePercent 10), ~/.claude/review-config.json (crossFamily prefer, no pick, no routing), ~/.agent-config-studio/usage-snapshot.json (`seats[].windows[]` with `usedPercent`, `resetsAt`, `kind`).
- **Most review-gate tests are `ci-only` in tests/SUITE, so ./verify.sh does NOT run them.** Run them directly (CHECKS).
- Many gate test files run automatic reviews without REVIEW_AUTHOR; rule 4 will make them stop. The fix is to give their run helper a default `REVIEW_AUTHOR` (pick a family whose vendor keeps today's selected reviewer where that matters), in a test-only commit (see STOP).
- tests/roles-pick.mjs:242 pins "Claude model-scoped labels … cannot exclude a builder"; the spec deliberately changes this for a scoped window whose `model` is that family. Test-only commit.

## OWNS
lib/roles.js, lib/roles-panel.js, lib/describe.js, lib/packs.js (role op only), lib/usage/claude.js (`shapeUsage` model field only), bin/model-id.mjs, packs/review-gate/runtime/review.mjs, packs/review-gate/runtime/review-config.example.json, packs/review-gate/instructions/review-gate.md, packs/review-gate/skills/{claude,codex}/{code-review,pr-review,security-check}/SKILL.md, packs/build/skills/{claude,codex}/build/SKILL.md, packs/README.md, docs/guide.md, public/*.js copy text only, CHANGELOG.md (an Unreleased entry if the file has that convention). Tests: new tests anywhere under tests/ and packs/*/tests/ (add new test files to tests/SUITE), and existing tests per STOP. Also builds/usage-aware-cross-vendor/log.md for decisions.

## MUST NOT TOUCH
- packs/review-gate/tests/review.test.mjs (frozen; it must pass unchanged — if it cannot, stop).
- Merge policy, push gate, REVIEW_GATE_OVERRIDE, the waive flow, hooks, merge.mjs, the advisor role and its commands.
- The installed copies (~/.agent-config-studio/review-gate/*, ~/.claude/skills/*) and the user's real ~/.agent-config-studio and ~/.claude files: tests use temp HOMEs only.
- No new UI controls; no retries, waiting or reset scheduling.

## CHECKS (foreground, timeout long enough to finish; report each command, exit status, pass/fail counts, and the diagnostic on any failure)
- `node tests/roles-pick.mjs`, `node tests/roles-unit.mjs`, `node tests/roles-security.mjs`, `node tests/roles.mjs`, `node tests/model-id-refresh.mjs`, `node tests/builder-settings.mjs`, `node tests/packs-review-settings.mjs`, `node tests/build-builder-skill.mjs`, `node tests/usage-claude.mjs`, `node tests/suite-coverage.mjs`, plus any tests/*.mjs that import roles-panel or describe (grep for them).
- `node --test packs/review-gate/tests/review.test.mjs` (frozen; must pass unchanged) and every other `packs/review-gate/tests/review.*.test.mjs` except review.manifest (slow; run it once at the end) — note review.packs and review.skills are `manual` and already fail on main: report their failures compared with `git stash`-free main results (check out main's version in a temp worktree under the scratch area if you need a baseline; never `git stash`).
- Do not run ./verify.sh; the orchestrator runs it at close.

## STOP
- Before editing, compare DONE MEANS with existing tests. A conflict with the frozen review.test.mjs → stop and report (outcome, test line, recommended rule). Any other existing-test change: allowed, but in its own commit touching test files only, never with code; the message names each changed assertion and the behavior it still guards. Never weaken an assertion to pass; swap whole-object shape checks for field checks plus explicit absence checks.
- An edit outside OWNS → stop and report.
- New decision logic beyond DONE MEANS (a new guard, matcher, or rule) → propose it, don't build it.

## Commits
Phase 1: roles/usage/model-id (+ its tests). Phase 2: gate. Phase 3: skills and docs. Separate test-only commits for existing-test changes. Commit messages describe the change; end each with:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## Report
Commits (sha + subject), each CHECK with exit status and counts, the existing-test changes with the assertions named, anything you did differently from the plan and why, and the sibling list below.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
