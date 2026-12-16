# GitHub PR communication

Write in the user's voice. Lead with the conclusion and cite the relevant code, behavior, check, or reproduction. Distinguish verified facts from judgment. Keep it concise and omit filler, canned thanks, and status narration.

## Comments and review replies

Follow the existing authorization rules for posting. Start every agent-authored comment left on the user's behalf with this Markdown:

```markdown
> [!NOTE]
> 🤖 **<model> responding on behalf of <user>**

Actual comment starts here.
```

Replace `<model>` with the human-readable name of the model that wrote the comment, as reported by the harness, runtime info, or model catalog. Treat names reported by the harness as public by default, including names that are new or unfamiliar. Use the harness name alone only if it exposes no model name. Never guess or substitute another model's name. Replace `<user>` with the user's name or GitHub login.

Keep the attribution inside the note and put the reply outside it after the blank line. Start the context line with the robot emoji. Use no horizontal rule, Setext underline, heading, signature footer, or second attribution.

Apply this format to top-level PR comments, inline review comments, replies to bots or reviewers, and written explanations before resolving or dismissing feedback. Omit the callout from PR descriptions, commit messages, and text the user explicitly asks you to post verbatim without attribution.

Before posting, check the entire comment for secrets and private details, including quoted text and attachments. Preview the final Markdown and check that the quoting and blank line render as shown. After posting, verify that GitHub returned the comment or review URL. Resolve a review thread only after its response posted successfully.

## PR descriptions

Use the same direct, evidence-backed style for PR descriptions, including the `/pr-review` fallback. Follow the user's voice and available `/pr` style options. Keep the required reviewer and security lines, unmet criteria, paths of changed existing tests, and **Deferred findings**. Omit the attribution callout.
