# Selective judgment

One PR. The setting, runtime evidence, instructions and interface must agree before use. Cristian approved selective judgment in the architect pilot. Judgment is mandatory at every level. A separate judge depends on the Build setting. No live rollout, role edits, approval changes or edits to the frozen review test.

## Acceptance criteria

- C1 Build settings persist Always, Selective and Off through ACS, reject invalid input, disclose the unset behavior and leave model choices in Roles. Verify with isolated config round trips and the UI.
- C2 The installed runtime and both Build skill sources implement the three modes and the five approved triggers, including a planning decision and reconsideration when evidence changes. Verify each trigger and a no-trigger case, including the lightweight path.
- C3 Every declared build records the decision and reason plus criterion, expectation, observed result, PASS or FAIL and evidence at the reviewed revision. Verify that missing, stale, failed or explicitly unverified proof cannot pass, including when no judge runs.
- C4 No-judge acceptance claims no judge provenance or review coverage. Verify that actual Grades retain one failed-criterion recheck, legacy records and ordinary PRs work, and review, security, close, test and merge safeguards remain intact.
- C5 Installed Build and PR review instructions and pack descriptions agree on ownership, specific unresolved escalations, retained approvals and pilot metrics. Verify supported install paths and document existing-install rollout without changing live settings.

## Phases

1. Implement the shared decision and recording contract with isolated regression tests. C3 and C4 must hold before consumers depend on it.
2. Connect the Build control, installation, instructions and operator documentation. Check C1–C5 together before the independent review.

Each phase uses the installed Grade workflow. The final PR review and configured security pass share one record. Run targeted tests at close. Preserve the installed Grade criteria close and any recheck. CI covers the broader suite.

## Builder selection

The change follows existing UI patterns. No exclusions beyond the picker’s usage filter.

```json
{"role":"builder","mode":"random","eligible":["sol","neon"],"skipped":[{"family":"opus","reason":"cached claude usage is below the 25% reserve"}],"usage":[{"family":"sol","status":"unknown","reason":"no cached reading for the active codex account"},{"family":"opus","status":"limited","remainingPercent":22,"reason":"cached claude usage is below the 25% reserve"},{"family":"neon","status":"available","remainingPercent":34.43836569786072,"reason":"cached gemini usage meets the reserve"}],"family":"sol","id":"gpt-6.2-sol","effort":"medium","effortSource":"role","selectedBy":"random","reason":"uniform draw from eligible builders","operatorNamed":false}
```

## Decision and proof

- Always, including an unset preference, grades full builds and keeps the existing lightweight exception. Selective uses the same five triggers for both paths. Off leaves verification with the participants. Honor a direct operator instruction to use a judge. Record the selective answer separately from the actual invocation.
- The PR owner checks for an explicit request, a credible irreversible loss or action, a migration integrity question that rehearsal and reconciliation leave unresolved, a critical inference executable checks cannot establish, or a material disagreement with the reviewer after a targeted check. A HIGH lane, size, a reversible rehearsed migration or a resolved disagreement is insufficient by itself.
- Declare a build and the approved criterion set at review, including slices. An ordinary plan alone has no effect. Match IDs and text exactly. Refresh proof at the closing revision after fixes. A missing or extra criterion, duplicate, stale proof or unverified PASS must fail validation. Preserve unresolved FAILs and any real Grade without inventing a judge or reviewer.
- A late Grade with new findings needs independent challenge before carry. Follow the existing limits and stop if they prevent that challenge. Keep the Grade recheck and the final criteria close distinct from PR review coverage.
- Resolve policy from home only. Use capability checks for mixed-version installs. Document explicit Selective activation, verification and rollback. Keep metrics in the existing record.
