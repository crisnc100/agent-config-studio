# Build log — usage-aware cross-vendor picks

Builder decisions, in the order they came up.

## Resolver (lib/roles.js, bin/model-id.mjs)

- Non-builder `pick` refusals keep the phrase "only the builder role can set …" for `mode`, `design` and `exclude`,
  so tests/roles-pick.mjs:59 (`{mode:'ordered'}` on advisor → /only the builder role/) passes unchanged.
- The scoped-window match uses the `model` field `shapeUsage` now writes; a window with only a label still never
  counts. tests/roles-pick.mjs:242 therefore needed no assertion change (its fixtures have no `model`); the new
  behaviour is covered in tests/roles-role-pick.mjs.
- The reset lift applies to the builder too (brief: "except for the reset rule"). Fixtures in roles-pick and
  model-id-refresh that reset within 60 s / 1 h moved to 7 days in test-only commits, so their reserve assertions
  still test the reserve.
- `pickRole` with an author whose vendor is the only one in the role: `sameVendor: true`, `why` "same vendor: every
  member is <vendor>, the author's vendor" rather than "other vendors out of usage", which would be untrue there.
- `pickRole` returns an error (exit 2) only when every member is paused or excluded, the author family is unknown,
  or the role does not resolve; usage never makes it an error.
- Describe keeps a non-builder role's stored `pick` only while the proposal keeps the role; a role the proposal
  drops goes with its pick (the builder keeps today's "preserve the whole builder" rule).
- A stale installed resolver refuses saving any non-builder `pick` (409, same check as builder settings), because an
  older resolver rejects the whole roles.json for it.

## Gate (review.mjs)

- The refusal line is printed directly (one stderr line), not through `stop()`, which wraps it in blank lines.
- A vendor name in REVIEW_AUTHOR still resolves (`vendorOfName`), as today; `agy` and unknown names refuse.
- The gate reads `usage` from `model-id --pick <role> --json` with no `--author` and decides candidates itself, so
  the author's vendor name form keeps working.
- Notes added: "ℹ <role> role out of usage: x (reason)" when any member is limited, and the existing-style
  "every reviewer role member is out of usage — using role order".

## Skills

- The Grade asks `ask-model --family "$family" --effort-from judge` instead of the plan's `--effort "$effort"` read
  from the pick with jq: review.packs' ROLE_JQ lint forbids jq `.effort` lookups in skills, and `--effort-from judge`
  is the same member → role → flavor rule `pickRole` used.
- The Neon exclusion is written without naming a family (review.packs forbids family names in shipped files): add
  `--exclude <that family>` when the judge role's note says the orchestrating family never grades its own work.
- packs/README.md states no prefer rule, so it is unchanged. CHANGELOG.md has no Unreleased section, so no entry.
