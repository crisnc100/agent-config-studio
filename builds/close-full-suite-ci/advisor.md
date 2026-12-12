## 1. SCOPE VERDICT

**Over-built** — (A) hardens an agent-set flag that PR 2 stops using in this repo, and it writes the same rule ("which tests must the close run, and who decides") a second time in parallel.

## 2. ADVISORY

I changed no file in the repo; the test experiment ran in a scratch copy under the temp folder.

**1. Don't build (A) as its own parallel PR. Split PR 2 instead.**
- **Why:** (A) and PR 2 item 2 both rewrite `review.mjs:3696-3733` and the same sentences in four SKILL.md files, README and RUNBOOK. `plan.md:5` already rejects parallel builds for this reason.
- **They also contradict:** (A) adds a refusal at HIGH, and PR 2 then leaves the full suite to CI at every lane. In ACS, (A)'s enforcement lasts only until PR 2 merges.
- **Parallel-safe split:**
  - **2a:** `merge.mjs:26`, skipped checks no longer green. It touches a different file, so build it now.
  - **2b:** PR 2 item 2 plus s2 and x1, as one rule. It must not merge before 2a, because leaving the suite to CI is only safe once a skipped check isn't green.

**2. The rule in 2b: the operator configures the full suite, and the close runs it itself.** This is your decision 1, and yes, it is simpler and stronger.
- **Setting:** one per-repo value, either `"ci"` or a command.
- **At a HIGH final lane (not only on a rise, which fixes s2):**
  - With a command, the close runs it, plus `--test-cmd` if one is passed.
  - With `"ci"`, the close runs targeted tests only and records that.
- **Where it lives:**
  - Add it to `OWN_FILE_KEYS` (`review.mjs:187`), or a branch could set its own suite to `true`.
  - Key it by `repoIdentity()` (`review.mjs:3233`) in the home config. The home config is one value for all repos, and an untracked repo file doesn't follow worktrees; this worktree has none.

**3. Cut these three things.**
- **The command comparison.** An exact match refuses `full && targeted`; a loose match is trivially satisfied. If the gate knows the command, it should run it.
- **The verifyCmd fallback.** verifyCmd also runs before every review (`review.mjs:2051-2053`, `5783`), so pointing it at a 10–20 minute suite (`review.mjs:826`) slows every review. It is `""` in the config in force today, so (A) would compare against nothing.
- **The `--full-suite` flag and the `fullSuite: true` log field.** Nothing reads that field anywhere in the repo.

**4. Don't refuse when the setting is absent.**
- I patched a scratch copy to refuse every HIGH close without `--full-suite`. Of 15 existing tests that failed, 13 fail because of the new rule: 7 in `review.tier.test.mjs`, 5 in `review.coverage.test.mjs`, 1 in `review.coverrule.test.mjs`. The other 2 only assert my patch's wording.
- The frozen `review.test.mjs` is unaffected (24 of 24 pass).
- Each changed test is a disclosure under PR 1's own rule, for a LOW finding.

**5. Add the missing piece: say what ran.**
- `--summary` prints only `No tests:` (`review.mjs:4524`, `4533`, `4950`), and the tier reason says just "tests passed" (`:3567`).
- Print the command, plus `Full suite: ran <cmd> | left to CI | not configured`. That removes s2's stated harm, an operator reading a HIGH close as full-suite tested.

**6. Leave s2's security half alone, and say so in the PR.**
- The finding itself notes the merge tier already goes HIGH on an unread owed file.
- Making that check unconditional would turn a failed security pass into a refused close, which adds a cycle.

**7. "Full suite" does not cover the gate's own tests.** This is a bigger gap than s2 or x1.
- The offline group runs 150 files and no review-gate test.
- CI's packs group runs 13 of the 33 review-gate test files, and 19 are `manual` (`tests/SUITE:260-289`).
- The manual ones include the tier, close, security and coverage tests, which cover the code 2b edits.
- The 2b brief's CHECKS must name those files, because no gate runs them. Moving them into CI is separate work: file it, don't build it here.

## 3. QUESTIONS

1. **Do you run the gate on any repo without CI where a HIGH close matters today?** Recommended: if you can't name one, ship only `"ci"` mode plus the summary line and defer the command mode. The cost is that x1 stays open for repos with no setting.
2. **At HIGH with no setting, refuse or record?** Recommended: record and print "not configured". Refusing forces setup in every repo and the 13 test edits.
3. **Under `"ci"` mode, HIGH changes in ACS skip the local-only tests (liveness, the manifest property test, live containment). Is that acceptable per PR?** Recommended: yes, with `./verify.sh` run before a release, and the summary line saying so.
