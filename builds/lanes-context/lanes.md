# Lane replay

Through 2026-12-18 16:41 UTC the log contains 126 lane-tagged reviews, excluding close records. The audit's 125-review sample gained one MEDIUM.

| Rules | HIGH | MEDIUM | LOW |
|---|---:|---:|---:|
| Logged | 100 | 23 | 3 |
| Narrow subject names | 98 | 25 | 3 |

The two moves to MEDIUM are ACS reviews ending in `f0f1ca` (`tests/single-delete.mjs`) and `f614ad` (`lib/batch-delete.js`). Both include logic and tests. The other 98 retain a HIGH reason.

## Attribution

For each HIGH review, replay the local Git diff from the logged base SHA's merge base to the head, with renames split into both paths. Match every path against each built-in rule. The log caps each reason at five paths. The built-ins reproduce every displayed reason and path, so no repo-specific pattern is needed to explain these reviews. The log does not preserve historical config and cannot exclude redundant overrides. Counts below include repeated paths across reviews and overlapping reasons.

| Repository | Lane paths including instructions | riskPaths | Always human |
|---|---:|---:|---:|
| AirFlo | 44 | 43 | 0 |
| Agent Config Studio | 32 | 5 | 6 |
| Ortega Solutions | 1 | 0 | 19 |

AirFlo's `apps/dealer-portal/app/(authed)/` matches the default `*auth*` in both lists. All 43 AirFlo risk hits remain HIGH. No reviewed checkout config supplies evidence for an `apps/**` lane override. If the owner wants to narrow that scope, consider repo risk patterns `**/auth/**`, `**/auth.*` and `**/migrations/**` in place of the respective substring patterns, retaining other risk rules and explicitly covering any access-control entry points outside those paths. A lanePaths change alone cannot remove a risk hit. ACS pack Markdown is protected by the instruction rule and runtime files by the built-in folder. Ortega Solutions mostly hits package manifests. No config edits are part of this replay.

## Default lane patterns

| Original | Subject or folder | Before | After |
|---|---|---:|---:|
| `*auth*` | `auth` | 278 | 29 |
| `*payment*` | `payment` or `payments` | 0 | 0 |
| `*billing*` | `billing` | 0 | 0 |
| `*checkout*` | `checkout` | 0 | 0 |
| `*money*` | `money` | 0 | 0 |
| `*migration*` | `migration` or `migrations` | 64 | 55 |
| `*delete*` | `delete` | 3 | 0 |
| `*purge*` | `purge` | 0 | 0 |
| `*destroy*` | `destroy` | 0 | 0 |
| `*cleanup*` | `cleanup` | 0 | 0 |
| `packs/review-gate/runtime/**` | `packs/review-gate/runtime/**` | 34 | 34 |
| `.github/**` | `.github/**` | 2 | 2 |

## Path matches

Each row counts reviews containing that path and pattern. The lane subject uses the whole directory name or the filename before its first dot. Zero after means the lane pattern stops matching, even if another rule keeps the review HIGH.

| Repo | Reason | Pattern | Path | Before | After |
|---|---|---|---|---:|---:|
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/follow-ups/team/actions.test.ts` | 4 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/follow-ups/team/actions.ts` | 3 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/follow-ups/team/page.tsx` | 3 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/[attachmentId]/page.tsx` | 16 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/actions.po-evidence-cases.test.ts` | 5 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/actions.po-evidence.test.ts` | 5 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/actions.test.ts` | 10 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/actions.ts` | 17 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/macola-oa-actions.test.ts` | 13 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/macola-oa-actions.ts` | 13 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/macola-oa-price-actions.test.ts` | 5 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/macola-oa-price-actions.ts` | 7 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/quote-link-action.test.ts` | 12 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/read-actions.ts` | 9 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/page.tsx` | 7 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/actions.ts` | 1 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/page.tsx` | 1 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/record-part-run.test.ts` | 1 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/set-left-work-order.test.ts` | 1 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/set-left/page.tsx` | 1 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/page.test.tsx` | 12 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/page.tsx` | 12 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/pdf/route.test.ts` | 12 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/pdf/route.ts` | 12 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/update/page.tsx` | 13 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/actions.ts` | 13 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/new/roll-off/page.tsx` | 11 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/rolloff-actions.test.ts` | 14 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/shipping/order-bol-actions.test.ts` | 2 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/shipping/order-bol-actions.ts` | 2 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/shipping/shipping-log-actions.ts` | 2 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/dashboard/page.tsx` | 7 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/app/(authed)/follow-ups/page.tsx` | 3 | 0 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/access-writes.contract.test.ts` | 4 | 4 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/access.test.ts` | 3 | 3 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/dealer-binding.contract.test.ts` | 1 | 1 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/followups.test.ts` | 3 | 3 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/followups.ts` | 3 | 3 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/quotes.test.ts` | 3 | 3 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/role-check-migration.test.ts` | 3 | 3 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/role-modules.test.ts` | 3 | 3 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/role-modules.ts` | 3 | 3 |
| AirFlo | high-lane paths | `*auth*` | `apps/dealer-portal/lib/auth/session.ts` | 3 | 3 |
| AirFlo | high-lane paths | `*migration*` | `apps/dealer-portal/lib/auth/role-check-migration.test.ts` | 3 | 0 |
| AirFlo | high-lane paths | `*migration*` | `apps/dealer-portal/lib/shipping/bol-from-orders-migration.contract.test.ts` | 3 | 0 |
| AirFlo | high-lane paths | `*migration*` | `apps/dealer-portal/lib/shipping/partial-shipment-migration.contract.test.ts` | 3 | 0 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261210120000_quote_followups.sql` | 3 | 3 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261210130000_sales_rep_role.sql` | 4 | 4 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261214101500_quote_sheets.sql` | 11 | 11 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261214101600_office_quotes_rolloff_saves.sql` | 12 | 12 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261217120000_macola_oa_intake.sql` | 9 | 9 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261217130000_order_macola_price_amendments.sql` | 7 | 7 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261217140000_macola_oa_decision.sql` | 5 | 5 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261217150000_part_run_counts.sql` | 1 | 1 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261217160000_partial_shipment_line_events.sql` | 2 | 2 |
| AirFlo | high-lane paths | `*migration*` | `supabase/migrations/20261217230118_count_covered_reversal.sql` | 1 | 1 |
| AirFlo | high-lane paths | `agent instructions` | `.claude/skills/decision/SKILL.md` | 1 | 1 |
| AirFlo | high-lane paths | `agent instructions` | `CLAUDE.md` | 1 | 1 |
| AirFlo | high-lane paths | `agent instructions` | `apps/dealer-portal/lib/production/CLAUDE.md` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/follow-ups/team/actions.test.ts` | 4 | 4 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/follow-ups/team/actions.ts` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/follow-ups/team/page.tsx` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/[attachmentId]/page.tsx` | 16 | 16 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/actions.po-evidence-cases.test.ts` | 5 | 5 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/actions.po-evidence.test.ts` | 5 | 5 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/actions.test.ts` | 10 | 10 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/actions.ts` | 17 | 17 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/macola-oa-actions.test.ts` | 13 | 13 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/macola-oa-actions.ts` | 13 | 13 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/macola-oa-price-actions.test.ts` | 5 | 5 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/macola-oa-price-actions.ts` | 7 | 7 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/quote-link-action.test.ts` | 12 | 12 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/intake/read-actions.ts` | 9 | 9 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/orders/page.tsx` | 7 | 7 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/actions.ts` | 1 | 1 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/page.tsx` | 1 | 1 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/record-part-run.test.ts` | 1 | 1 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/set-left-work-order.test.ts` | 1 | 1 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/production/set-left/page.tsx` | 1 | 1 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/page.test.tsx` | 12 | 12 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/page.tsx` | 12 | 12 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/pdf/route.test.ts` | 12 | 12 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/pdf/route.ts` | 12 | 12 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/[quoteNo]/update/page.tsx` | 13 | 13 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/actions.ts` | 13 | 13 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/new/roll-off/page.tsx` | 11 | 11 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/quotes/rolloff-actions.test.ts` | 14 | 14 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/shipping/order-bol-actions.test.ts` | 2 | 2 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/shipping/order-bol-actions.ts` | 2 | 2 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/admin/shipping/shipping-log-actions.ts` | 2 | 2 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/dashboard/page.tsx` | 7 | 7 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/app/(authed)/follow-ups/page.tsx` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/access-writes.contract.test.ts` | 4 | 4 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/access.test.ts` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/dealer-binding.contract.test.ts` | 1 | 1 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/followups.test.ts` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/followups.ts` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/quotes.test.ts` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/role-check-migration.test.ts` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/role-modules.test.ts` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/role-modules.ts` | 3 | 3 |
| AirFlo | riskPaths | `*auth*` | `apps/dealer-portal/lib/auth/session.ts` | 3 | 3 |
| AirFlo | riskPaths | `*migration*` | `apps/dealer-portal/lib/auth/role-check-migration.test.ts` | 3 | 3 |
| AirFlo | riskPaths | `*migration*` | `apps/dealer-portal/lib/shipping/bol-from-orders-migration.contract.test.ts` | 3 | 3 |
| AirFlo | riskPaths | `*migration*` | `apps/dealer-portal/lib/shipping/partial-shipment-migration.contract.test.ts` | 3 | 3 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261210120000_quote_followups.sql` | 3 | 3 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261210130000_sales_rep_role.sql` | 4 | 4 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261214101500_quote_sheets.sql` | 11 | 11 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261214101600_office_quotes_rolloff_saves.sql` | 12 | 12 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261217120000_macola_oa_intake.sql` | 9 | 9 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261217130000_order_macola_price_amendments.sql` | 7 | 7 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261217140000_macola_oa_decision.sql` | 5 | 5 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261217150000_part_run_counts.sql` | 1 | 1 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261217160000_partial_shipment_line_events.sql` | 2 | 2 |
| AirFlo | riskPaths | `*migration*` | `supabase/migrations/20261217230118_count_covered_reversal.sql` | 1 | 1 |
| agent-config-studio | always human | `.github/workflows/**` | `.github/workflows/ci.yml` | 2 | 2 |
| agent-config-studio | always human | `package.json` | `package.json` | 4 | 4 |
| agent-config-studio | always human | `package.json` | `typecheck/package.json` | 1 | 1 |
| agent-config-studio | high-lane paths | `*delete*` | `lib/batch-delete.js` | 1 | 0 |
| agent-config-studio | high-lane paths | `*delete*` | `tests/single-delete.mjs` | 2 | 0 |
| agent-config-studio | high-lane paths | `.github/**` | `.github/workflows/ci.yml` | 2 | 2 |
| agent-config-studio | high-lane paths | `agent instructions` | `AGENTS.md` | 1 | 1 |
| agent-config-studio | high-lane paths | `agent instructions` | `CLAUDE.md` | 1 | 1 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/KNOWN-LIMITS.md` | 6 | 6 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/README.md` | 14 | 14 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/advisor/skills/claude/advisor/SKILL.md` | 3 | 3 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/advisor/skills/codex/advisor/SKILL.md` | 3 | 3 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/build/skills/claude/build/SKILL.md` | 15 | 15 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/build/skills/codex/build/SKILL.md` | 15 | 15 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/cursor/session/cursor-note.md` | 2 | 2 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/orca/skills/claude/orca-workflow/SKILL.md` | 2 | 2 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/orca/skills/codex/orca-workflow/SKILL.md` | 2 | 2 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/pr/skills/claude/pr/SKILL.md` | 1 | 1 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/pr/skills/codex/pr/SKILL.md` | 1 | 1 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/instructions/review-gate.md` | 12 | 12 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/skills/claude/code-review/SKILL.md` | 10 | 10 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/skills/claude/context-pass/SKILL.md` | 3 | 3 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/skills/claude/pr-review/SKILL.md` | 13 | 13 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/skills/claude/security-check/SKILL.md` | 4 | 4 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/skills/codex/code-review/SKILL.md` | 8 | 8 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/skills/codex/context-pass/SKILL.md` | 3 | 3 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/skills/codex/pr-review/SKILL.md` | 13 | 13 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/review-gate/skills/codex/security-check/SKILL.md` | 4 | 4 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/second-opinion/skills/claude/second-opinion/SKILL.md` | 3 | 3 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/second-opinion/skills/codex/second-opinion/SKILL.md` | 3 | 3 |
| agent-config-studio | high-lane paths | `agent instructions` | `packs/shared/github-communication.md` | 1 | 1 |
| agent-config-studio | high-lane paths | `packs/review-gate/runtime/**` | `packs/review-gate/runtime/hooks/agent-guard` | 2 | 2 |
| agent-config-studio | high-lane paths | `packs/review-gate/runtime/**` | `packs/review-gate/runtime/hooks/agent-guard.mjs` | 2 | 2 |
| agent-config-studio | high-lane paths | `packs/review-gate/runtime/**` | `packs/review-gate/runtime/hooks/gemini-hooks.mjs` | 2 | 2 |
| agent-config-studio | high-lane paths | `packs/review-gate/runtime/**` | `packs/review-gate/runtime/hooks/install-agent-guard.mjs` | 2 | 2 |
| agent-config-studio | high-lane paths | `packs/review-gate/runtime/**` | `packs/review-gate/runtime/merge.mjs` | 1 | 1 |
| agent-config-studio | high-lane paths | `packs/review-gate/runtime/**` | `packs/review-gate/runtime/review-config.example.json` | 11 | 11 |
| agent-config-studio | high-lane paths | `packs/review-gate/runtime/**` | `packs/review-gate/runtime/review.mjs` | 14 | 14 |
| agent-config-studio | riskPaths | `*security*` | `packs/review-gate/skills/claude/security-check/SKILL.md` | 4 | 4 |
| agent-config-studio | riskPaths | `*security*` | `packs/review-gate/skills/codex/security-check/SKILL.md` | 4 | 4 |
| agent-config-studio | riskPaths | `*security*` | `packs/review-gate/tests/review.security-only.test.mjs` | 4 | 4 |
| agent-config-studio | riskPaths | `*security*` | `packs/review-gate/tests/review.security.test.mjs` | 5 | 5 |
| ortegasolutions | always human | `package.json` | `package.json` | 19 | 19 |
| ortegasolutions | high-lane paths | `agent instructions` | `AGENTS.md` | 1 | 1 |
| ortegasolutions | high-lane paths | `agent instructions` | `CLAUDE.md` | 1 | 1 |
