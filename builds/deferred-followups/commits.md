# Commit handoff

Git could not create the worktree index lock, so the four commits remain pending. Use `git commit -F .commit-msg.txt` for each. Remove `.commit-msg.txt` after the last commit.

## 1. Guide corrections

Files

- `docs/guide.md`

Message

```text
Document Cursor agreement delivery and proposal context
```

## 2. Audit logic

Files

- `lib/audit.js`

Message

```text
Share managed-block eligibility between audit scan and fix
```

## 3. Historical guide comparison

Files

- `tests/guide-moved.mjs`

Stage only the historical comparison hunks. They update the opening comment, define `MOVE_COMMIT`, read the guide snapshot with `git show`, and use it for `guideBody` and the equality label. Leave the Learn more changes for commit 4.

Message

```text
Verify the guide move against the merged snapshot

Compare c11ea69:docs/guide.md with b451a70:README.md so the body
equality assertion still guards the word-for-word move with only the
listed link rewrites. Keep the pointer and link checks on the working tree.
```

## 4. Regression tests and report

Files

- `tests/audit.mjs`
- `tests/guide-moved.mjs` (remaining Learn more hunks)
- `builds/deferred-followups/report.md` (stage with `git add -f`)

Message

```text
Cover shell marker comments and required Learn more links

Exercise proposals for shell fixes with both marker namespaces. Require
each named Learn more destination exactly once and check missing,
duplicated, and replaced destinations.
```

## Fix round 1

Apply these two commits in order on `deferred-followups`, starting from `70f7e5b`.

### 1. f1

Files

- `lib/audit.js`
- `tests/audit.mjs`

Message

```text
Protect managed blocks reached through instruction aliases

Mark a skill file as an instruction when an instruction alias resolves
to it. Cover guide and agreement fix suppression, proposal rejection,
and preservation during fixes outside either block.
```

### 2. f2

Files

- `tests/guide-moved.mjs`
- `builds/deferred-followups/commits.md`
- `builds/deferred-followups/report.md`

Message

```text
Check Learn more link destinations separately from URL format

Assert the full-URL diagnostic for a valid relative link and the anchor
diagnostic for a broken link. Count full and relative links to the same
destination together so the missing-link assertion independently guards
the exactly-once rule. Record the fix round checks and commit handoff.
```

## Fix round 2

Files

- `tests/guide-moved.mjs`

Message

```text
Reject malformed Learn more paths before counting destinations

Compare valid Learn more destinations verbatim. Assert that a GitHub
URL with empty and parent path segments and a relative URL with a
leading dot segment each report a malformed destination and leave the
required target missing. Keep the mixed full and relative duplicate
assertion with a plain relative path.
```
