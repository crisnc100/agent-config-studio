# Pack skills agree with the working agreement; slimmer Model guide

Outcome: the pack skills stop contradicting the operator's working agreement on PR review and test changes, the generated Model guide drops the per-family briefing section (pointing at `model-id --flavor` instead), and two leftovers from #167 are fixed.

Path: Lightweight (one builder call, wording plus a small renderer change, fully reversible, tests prove it). One PR: the parts are small and share one review slice.
Dedicated judge: no. No data loss, no migration, every criterion is checkable by grep or test, no reviewer/owner dispute.

Builder record:
```json
{"role":"builder","mode":"random","family":"opus","id":"claude-opus-5-5","effort":"medium","effortSource":"role","selectedBy":"random","reason":"uniform draw from eligible builders","operatorNamed":false}
```
Exclusions: neon (near its usage limit, per the architect).

Commits (test changes apart from code):
1. Skill and pack wording (items 1, 2, 3, 4b, 6).
2. Guide renderer (item 4a), plus any UI text it needs.
3. Test-only: guide assertions that pinned the removed section and old footer.
4. Test-only: packs-workflow beside cases by id, and the build pack note regex.

## Acceptance criteria

| id | criterion | verification |
|---|---|---|
| C1 | `grep -rn "Everyday PRs\|surface it to the driver instead" packs/` prints nothing | grep |
| C2 | `/code-review` reads as the default tier for spot checks and phase checkpoints; a PR's review goes through `/pr-review`; tiers do the same things | read the tier table (claude) and the codex copy |
| C3 | `/build` Lightweight cell (both copies): verify the committed diff; `/pr-review` when the branch is ready for its PR; a checkpoint before that may use `/code-review`. One cell. The build pack's workflow note says the same | read both, pack.json note |
| C4 | `/build` hard rule: a builder reports a wrong-seeming check to its owner, who decides per the test-change rule; intent/scope goes to the architect; approved test change needs operator approval only when repo instructions or the brief protect the test. Grade FAIL bullet unchanged. Codex copy agrees | read both |
| C5 | Guide has no "Briefing each family"; footer tells the reader to run `model-id --flavor <family>` before briefing or choosing that family, keeps `model-id --role` and `model-id <family>`; size printed before/after | temp-HOME render script |
| C6 | Every pack skill that briefs or launches a family tells the reader to read `model-id --flavor <family>` first (both copies) | grep |
| C7 | Report where "Avoid for" is enforced or shown outside the guide | builder report + file:line |
| C8 | Tests and UI that asserted the old section/footer updated; Models page still renders the guide preview | targeted tests incl. model-guide-ui |
| C9 | packs-workflow beside cases select steps by id and each fails for its named reason | temporary validator break, evidence in report |
| C10 | cursor note points at `/build`'s dispatch order; Cursor fallback `ask-model --build`; the Codex-commit fact kept only if still true | read + ask-model source |
| C11 | offline + packs suites green | `node tests/run.mjs offline --jobs 4`, packs groups |
