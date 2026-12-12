# Builder brief, round 4: PR 1, the two remaining test conflicts

Everything in builds/proportionate-review/brief-1.md still applies. Your code, skill and doc work and your new tests are committed (333086a, 1bbdf24). Your sandbox can't write git: leave every edit uncommitted.

1. **Approved, exactly as you proposed:**
   - **review.tier.test.mjs:367:** pass `--full-suite` with the stub test command on that close. Keep the assertion that the whole diff produces a HIGH merge tier.
   - **review.security.test.mjs:430:** start the legacy coverage scenario with `--lane medium`, so it still tests unseen files and the HIGH merge tier. Add a separate assertion that a real LOW-to-MEDIUM rise refuses the close when security is owed.

   Change nothing else in those tests. In your report, name each changed line and the behavior it still guards.
2. **OWNS now also includes** packs/build/skills/{claude,codex}/build/SKILL.md. Update the handoff text so it matches the new order (optional context pass before review; one fix round, no re-slice), and nothing else.
3. **Run** review.tier, review.security, review.skills, review.packs, review.close and review.fixclose, and report the verbatim counts. The only failures allowed are the two pre-existing ones.
