Fix round for tip slice review 2026-12-09-17-11-26-e35571. Start from HEAD (your f89f492 plus a builds/ commit); leave builds/ alone.

f1 MEDIUM 15/100 (likelihood 3/10 × impact 5/10), review.mjs:4847: "A complete sliced close can still hide the older close that covers a text-only follow-up. After a complete close, edit guide.md, then close an a.js-only slice at the new tip. The slice is complete for its scope, so it becomes the selected close, but guide.md becomes unseen because textOnly is empty. This fallback only runs for partial closes; even then, it tries only the first complete candidate, which can be that same non-covering slice."

This is the second finding of the same kind (the first was the partial re-close). Fix the cause, not this case.
Goal: adding any later close (partial, sliced or complete) never turns a push that was covered into an uncovered one, and never covers what wasn't covered. Suggestion: instead of picking one tip close by a fixed order and then a single fallback, try the usable candidates in order and take the first whose resulting coverage is complete (falling back to the first candidate's result when none is, so error messages stay as they are). Say so if that's not sound.

Tests first, at least:
- a complete close, a doc follow-up, then an a.js-only slice close at the tip → covered;
- the same with a partial re-close → covered;
- a code follow-up in each variant → still uncovered.
Run: review.gate, review.coverage, review.coverrule, review.manifest, review.merge, review.slices (foreground).
Commit: "Coverage tries every usable close, so a later close never hides one that covers", ending with a blank line and: Claude-Session: https://claude.ai/code/session_01QQJ3FNG3WLpnptNs1uCHGW. Bundle if git is blocked.
Report short: change, pass counts, sha, and a sibling check of other places that pick a single close (--summary carry, exact-tree carry, closeLines).
