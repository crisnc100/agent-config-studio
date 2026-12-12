# Close blocker for PR 1: tests/readme.mjs

The close's full suite failed on one test:
  FAIL 1 every inline command in the README (79) is run by the stranger test or checked to exist — node ~/.agent-config-studio/review-gate/review.mjs --lane-json

README.md:1140 writes the full command as an inline code span. tests/readme.mjs only accepts inline commands it can run or verify, and a `node <path>` span is neither.

Goal: README still tells the reader how to see the lane, and tests/readme.mjs passes. Don't edit tests/readme.mjs. Reword the README line so the flag is named without an inline `node …` command span, for example "run review.mjs with `--lane-json`", in the style other README sections use for review.mjs flags. Check every other README or RUNBOOK line you added in this branch for the same problem.

OWNS: README.md and RUNBOOK.md only. Leave edits uncommitted (your sandbox can't write git).
CHECKS: `node tests/readme.mjs`, and report its verbatim summary line.
