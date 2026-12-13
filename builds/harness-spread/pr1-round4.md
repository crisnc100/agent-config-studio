# PR 1, round 4: Sol's weakening findings on the test-only commit (f7535f8)

pr1-brief.md and the later rounds still apply. A cross-vendor check (Sol) rated four of your changed
assertions WEAKER. Each finding and the goal it implies:

1. `tests/harness-registry.mjs:247` `malformed.targets.length === 5`: "a fallback returning the original
   four plus the stale `valid` entry, with agy missing, passes the new count and fails the old one."
   Goal: the assertion names the exact keys, `claude,codex,grok,cursor,agy`, not a count.
2. `tests/model-guide-routes.mjs:176` `updated.length === 5 && every current`: "four current rows plus a
   duplicate current cursor row pass with agy missing." Goal: the exact key list, and every row current.
3. `tests/model-guide.mjs:437` `st.length === 5`: "four rows plus a duplicate cursor row pass with agy
   missing." Goal: the exact key list.
4. `tests/harness-registry.mjs:258`, the gemini-seat case: "Gemini now maps to agy, so a broken lookup
   that offers `codex` for an unmapped harness would fail the old case and pass this one." Goal: keep a
   case proving that a harness with no guide target gets no offer. Every seat vendor now has a target, so
   prove it one level down: `templateOffer` (lib/model-guide.js) given a harness key with no target returns
   no offer. Add that to tests/model-guide.mjs.

Make these changes in test files only, as one commit. Change nothing else. In your report, list each
assertion's old and new text and the behavior it guards.
- `git add tests/model-guide.mjs tests/model-guide-routes.mjs tests/harness-registry.mjs`
- `git commit -m "Harness list assertions check exact keys, and an unmapped harness gets no offer"`

CHECKS: `node tests/model-guide.mjs`, `node tests/model-guide-routes.mjs`, `node tests/harness-registry.mjs`.
The routes and registry tests listen on 127.0.0.1; if your sandbox refuses the port (EPERM), say so and
the orchestrator runs them.
