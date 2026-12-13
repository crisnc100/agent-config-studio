# Probe fix round (review 2026-12-13-19-18-01-b5f74e)

probe-brief.md and its safety rules still apply, now strictly. The review found that one run broke them and
that several conclusions are not backed by any committed script or result. The repository is PUBLIC.

## What must be true when you finish
1. **No run can reach the real ~/.gemini (f1 HIGH, s1).** d-flags.sh started agy with no `--gemini_dir`
   (the env-var case); it ran against the real ~/.gemini and left conversation 25be35bc… there at 13:41.
   Remove that invocation (record the env var as "ignored" from the result already captured). Every script
   runs with `set -euo pipefail`, verifies it is inside its temp dir before launching agy, and refuses a
   label or destination outside a dedicated probe root under $TMPDIR (f2, f11). probe.md's isolation claim
   and its "changed outside $TMPDIR" paragraph name the env-var run and what it left. Do not delete anything
   in ~/.gemini; Cris decides that.
2. **Every claim is backed or marked.** For each claim the review lists (f3, f4, f5, f6, f7, f8, f10, s2),
   either re-run it with its evidence committed, or mark it `unverified: seen by hand, not recorded`.
   Re-run these, because decisions rest on them:
   - D7 option c: a clean `--gemini_dir` run that records the sign-in lines, the actual model in use, and,
     with no CMUX_ANTIGRAVITY_HOOKS_DISABLED, a marker hook in a second dir standing in for the default home,
     proving that dir's hooks do not load.
   - T3 and an existing worktree: start a T3 thread on a path inside an existing sibling worktree of the
     scratch repo (made with `git worktree add`), and record the thread's `pwd` and
     `git rev-parse --show-toplevel`. Same for each provider you can run without starting another model
     beyond the scratch thread (agy is fine; say if Claude or Codex can't be run under the brief).
   - T3 deny: record `git config --get core.hooksPath` and the hook-log count after each thread, and a
     before/after listing of the provider dir's config/ (backup and restore as before).
   - The interactive deny: capture the denial from the session transcript, or narrow the claim.
   - AGENTS.md: report only the sizes and truncation actually observed; add boundary and multibyte fixtures
     for both files if you can do it inside the temp dir.
3. **t3-verdict.md:** gate usability is unverified where no gate run is recorded (f8); "full-access" is
   stated for the observed thread only (f10); the skills cell refers to the agy skills PR (#147), not PR 2
   (f9); the worktree row reflects the new recorded result.
4. **Privacy (s3, public repo):** replace the skill inventory in results/f.txt with its count plus the first
   and last name; shorten the provider hash to `<hash>` in every result file; remove the third-party skill
   name from probe.md, t3-verdict.md and t3-caps.json.

## Commit
`git add -f builds/harness-spread` then `git commit -m "Probe fix: confined runs, recorded evidence, redactions"`.
Report: each finding id with fixed / marked unverified, the new D7 and worktree results in one line each,
and anything you touched outside $TMPDIR.
