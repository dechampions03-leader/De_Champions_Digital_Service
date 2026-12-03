# DCDS Five-Feature Growth System

**Programme:** Learn · Build · Prove · Connect · Earn  
**Implementation approach:** phased releases, integrated with the current DCDS platform rather than five disconnected products.

## Product sequence

| Phase | Feature | Main outcome | Existing DCDS foundation to reuse |
|---|---|---|---|
| 1 | Skill Passport | One clear record of learning and evidence | Student identity profiles, certificate registry, private credential review, approved projects, lesson and assessment records |
| 2 | Reality Lab | Practical briefs, challenges, submissions and review | Assessments, Creative Showcase, portfolio moderation and learning-centre administration |
| 3 | Deyriva Learning Twin | Personalised learning guidance grounded in recorded progress | Deyriva, lesson progress, quizzes, assignment feedback and private student learning memory |
| 4 | Opportunity Radar | Relevant, curated opportunities matched to demonstrated evidence | Career profiles, mentor directory, published opportunities and applications |
| 5 | Creator-to-Commerce Studio | A governed marketplace for original student-created digital products | Creative Showcase, regional pricing, Flutterwave checkout, affiliate attribution and payout operations |

## Phase 1 — Skill Passport (current release)

### Scope
- A private, authenticated student page that aggregates the student's own records.
- DCDS certificate records with links to the existing independent certificate verifier.
- Administrator-verified external credential metadata.
- Moderator-approved project titles and descriptions.
- Self-listed skills shown separately from verified credentials.
- Learning activity counts shown as progress, not as proof of professional competence.
- A profile-sharing shortcut only when the existing age-reviewed profile is approved.

### Privacy and trust boundaries
- Never expose credential storage paths, uploaded files, reviewer notes, private contact details or another student's records.
- Keep the complete Skill Passport private by default.
- Do not create an anonymous/public passport endpoint in this phase.
- Preserve age-band, guardian-consent, profile-approval and block safeguards on profile sharing.
- A course certificate proves the recorded certificate award; it must not be described as proof of professional mastery.
- Do not invent a composite skill score or employment-readiness guarantee.

### Acceptance checks
1. A signed-out visitor cannot view the passport.
2. A signed-in student sees only their own records under existing RLS.
3. Revoked certificates are excluded.
4. External credentials appear as verified only after DCDS administrator review.
5. Only approved project posts appear; private attachments are not displayed.
6. Self-listed skill tags and learning counts are clearly labelled.
7. The existing age-matched profile route remains the only profile-sharing route.
8. The page is included in the website and Capacitor mobile bundles.

## Phase 2 — Reality Lab (development implementation)

The first Reality Lab release uses three dedicated records rather than turning the course assignments table into a second challenge catalogue:

- `dcds_reality_challenges`: administrator-managed briefs, skill area, practice/competition/sponsored type, difficulty, deliverables, review criteria, estimated effort, Africa/Lagos deadline, late-submission rule and publication state.
- `dcds_reality_submissions`: one private submission per student per challenge, with a project title, explanation and optional reviewer-accessible URL. This first release does not upload or host student project files.
- `dcds_reality_reviews`: private DCDS review status, 0–100 score, feedback and reviewer audit timestamps.

### Student experience
- Open published challenges, inspect the brief, deliverables, evaluation criteria and deadline.
- Submit an explanation and optional work link.
- Track their own submission and DCDS feedback.
- Revise work only when a reviewer requests changes.
- See approved completions in the private Skill Passport. The Passport shows the reviewed challenge title, skill area, completion date and optional score; it does not expose submission text, links or private feedback.

### Administrator experience
- Create and save draft challenges or publish them to verified students.
- Close or archive briefs.
- Review each student's private submission, optionally score it, request a revision, mark it completed or record that it was not approved.
- Record feedback before completing or requesting a revision.

### Privacy and release boundaries
- Verified students can read published briefs and only their own submissions and reviews.
- DCDS administrators manage briefs and review all submissions.
- Anonymous access is not granted to the challenge, submission or review tables.
- A competition or sponsored label does not guarantee a prize, job, client or payment.
- This phase stores links to student work; it does not create a public file bucket or add new storage costs.
- Development migration only: production remains unchanged until the branch is reviewed, merged and the migration is deliberately released.

### Acceptance checks
1. A signed-out visitor cannot query the Reality Lab tables.
2. A verified student can see published briefs but cannot see draft briefs.
3. A student can create only one submission per challenge and cannot assign it to another account.
4. Students cannot read or update another student's submission or review.
5. A reviewer can request changes; the owner can revise and resubmit.
6. A student cannot mark their own challenge completed or write reviewer feedback.
7. Only a DCDS reviewer can mark a challenge completed.
8. The private Skill Passport shows completed reviews only and does not reveal submitted work links or private feedback.
9. Admin challenge deadlines are interpreted and displayed in Africa/Lagos time.
10. Both Reality Lab pages are included in the website routes and Capacitor mobile bundle.

## Phase 3 — Deyriva Learning Twin

Use permitted student-owned learning records to identify unfinished lessons, repeated quiz difficulties and missing practice. Deyriva should recommend the next lesson or exercise and explain why. Students must be able to inspect and reset optional learning preferences. Keep the current verified-user and child-safety controls; do not use private conversations as public evidence or expose one student's learning history to another.

## Phase 4 — Opportunity Radar

Use administrator-curated opportunities and explicit eligibility information. Matching can consider skills, approved evidence, stated interests, location and remote preferences, but must explain why an item is suggested. Add closing dates, organisation verification, reporting and anti-scam warnings. Do not promise jobs, clients, scholarships or income.

## Phase 5 — Creator-to-Commerce Studio

Allow creators to list original digital products with clear ownership, licence, preview, price, refund terms and moderation status. Keep product revenue, platform fees, affiliate commissions and creator payouts as separate ledger events. Do not activate payouts until reconciliation, fraud controls, tax/legal requirements, dispute handling and admin review are tested. Add special safeguards for under-18 creators, including guardian and payout restrictions where legally required.

## Release discipline

Each phase should be delivered on its own feature branch and reviewed before production deployment. Reuse existing data and access controls where possible; add a database migration only when an actual missing capability is identified. Every schema change must include owner-aware RLS, explicit grants, rollback notes and verification in the connected development project before production rollout.
