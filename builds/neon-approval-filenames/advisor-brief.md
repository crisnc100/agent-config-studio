# THE ASK
Cris named Neon for its first real qualification task. Original scope: fix #124 approval-filename false positive; a missing-file ERROR merely naming approvals.md or consent-form.txt is not-found, but real approval/consent refusals remain caught. Only the approval/consent branch of agyRefusal may change, all other branches and the refusal pipeline are off limits. No new rules without advisor first. Orchestrator owns reviews; Neon alone builds; no replacement to earn qualification. No live permission probe or new model test calls; normal small PR, installed review toCIgreen/needs-human, nevermerge.

# WHAT WE KNOW
Base main dece9cc includes124125126. Initial Neon high build took273seconds,1call, no refusedactions, test-onlycommit e516dc8 adds4cases with all previous assertions unchanged. Source1d702de adds !/ENOENT|no such file|not found/i to the approval branch. Two missingfilenamecases fail on main and pass now; all7targetedsuitesgreen. Properreview2026-11-29-03-30-36-d5b01d: Sol-prev f1LOW7/100(1x7) andMythos s1MEDIUM14/100(2x7) bothreproduce realapprovalwith amissingmarker in filename/command beingreportedclean. E.g. ERROR approval required for /repo/ENOENT.md; consent required for /repo/not found.txt. The normal-command variant is approval required for grep -n "not found" source; whether realagy echoes commands in ERROR is unverified. Existing observed realapproval refusals used result.denied_actions, unchanged. No newnativeprobes authorized.

# CURRENT DIRECTION
Fix the new mixed-message false negative in the single allowed fix round, with Neon stillauthor. Keep the change inside approvalbranch, allotherbranches byteidentical and unchanged fullpipeline. A blanket notfound-anywhere carveout is too broad. Your job is scope/direction before any newmatchinglogic; donotwritecode. We favor the smallest semantic distinction that meets C1 and C2, not a generic filepath parser or newrefusal category.

# DECISIONS IN PLAY
1. Recommend one boundedrepair for the approvalbranch: preserve realapproval/consent-required refusals evenwhen command/path quotes notfoundmarker, while ordinarymissingfile messages withapprovalwords reach existingnotfoundbranch. Evaluate whether explicitapproval-needlanguage or leadingmissingfilediagnostic is the safer scopedchange; ordinarymissingfilemarkers mayfollowthefilename, so do notsilentlynarrowgoal toleadingmarkers only.
2. State the exact rule introduced (if any), why it implements the alreadyapproved C1/C2 rather than expanding scope, and minimal testmatrix. No changes to otherbranches, stepmetadata/pipeline/signatures orpermissionpolicy. If no safe smallrule can satisfybarwithinbounds, saythat andname only the human-owned tradeoff; do notrecommend a differentbuilder/benchmark or newlivecalls.
3. Ground the choice in currentcode/tests and reportweakspots. No newregexpatterns areauthorized tobuilderuntil thisreadiscomplete; no newsourceimplementationbyseat/advisor.

# READ FIRST
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-neon-approval-filenames/builds/neon-approval-filenames/plan.md
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-neon-approval-filenames/builds/neon-approval-filenames/review.json
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-neon-approval-filenames/builds/neon-approval-filenames/log.md
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-neon-approval-filenames/tools/ask-model.mjs
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-neon-approval-filenames/tests/ask-model-build-evidence.mjs
/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-neon-approval-filenames/docs/neon-builder.md
