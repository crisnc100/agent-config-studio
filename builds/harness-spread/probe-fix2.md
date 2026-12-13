# Probe fix round 2 (review 2026-12-13-19-45-31-29d804)

The full findings text is in $TMPDIR/probe-review2-findings.txt (after the ===FINDINGS_JSON=== line);
the review report is reviews/2026-12-13-19-45-31-29d804/code-review.md. probe-brief.md's safety rules
still hold. **Run no agy, T3 or other model this round.** Fix scripts so a future re-run is safe, and fix
the record so it claims only what the committed results show.

## DONE MEANS
- **f2, s1 (t3.sh hooks.json):** before any backup or write, the script stops if `config/hooks.json` is a
  symlink (dangling included), if the resolved config dir is not inside the provider dir, if a
  `.bak-probe` already exists, or if the existing hooks.json is the probe's own.
- **f1, f3 (t3.sh):** the real ~/.gemini is checked after every T3 call and a change stops the script
  (non-zero), with cleanup still running; one EXIT handler cleans the hook and the scratch project until the
  end, and a cleanup that cannot be verified makes the exit non-zero.
- **f4, f5 (common.sh):** agy_run stops before launching agy if its timestamp file can't be made, and
  treats a failed scan as a stop, not "unchanged"; this holds even when callers use `||`. run_dir prints
  the dir only after rm and mkdir both succeed.
- **f6:** probe.md states only what d.sh shows (clean dir loaded 0 hooks; stand-in marker fired only when
  selected). Whether agy also consults its real default home when `--gemini_dir` is set is marked
  `unverified`, with the test that would prove it (a temporary HOME as the default).
- **f7:** 24,000 bytes is the tested safe size; 24,100 was cut (log: 24,002); the exact cutoff is unverified.
- **f8, s4:** the "changes outside the probe root" list adds each T3 thread's conversation under
  `<provider dir>/antigravity-acp/brain/` and T3's own thread records, with retention marked unverified;
  "nothing written to ~/.claude or ~/.codex" is marked unverified (no script watched them).
- **f9:** the three links into ~/.gemini are mcp_config.json, skills and skills.json, as results/t3.txt shows.
- Re-read t3-verdict.md and change any line these corrections make untrue.

## OWNS
builds/harness-spread/probe/** and builds/harness-spread/probe.md and t3-verdict.md.

## MUST NOT TOUCH
Anything outside builds/harness-spread/; results files (they are records of runs; don't edit them); the
real ~/.gemini, ~/.claude, ~/.codex, ~/.t3.

## CHECKS
`bash -n` on every changed script; for f4/f5, a stub test like the reviewer's (failing mktemp, find, rm,
mkdir on PATH) run in $TMPDIR, showing the script stops before agy would launch; report each command, its
exit status and output.

## STOP
If a fix needs a new agy/T3 run to be honest, mark the claim unverified instead and say so.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.

Commit: `git add -f builds/harness-spread && git commit -m "Probe fix 2: safe T3 hook handling, fail-closed checks, narrowed claims"`.
