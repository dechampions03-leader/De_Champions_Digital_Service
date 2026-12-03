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

## Phase 3 — Deyriva Learning Twin (development implementation)

### Student experience
- A private, signed-in student page summarises the student's own enrolled courses, recorded lesson completion, unfinished lessons, recent resume point, repeated below-pass quiz attempts and published assignment follow-up.
- A next-step panel prioritises an assignment returned for revision, repeated quiz practice, a published assignment with no submission, or the next unfinished lesson. Each suggestion explains the recorded signal behind it.
- Students can set a learning goal, preferred learning style, pace, weekly lesson goal, available study time and up to eight focus skill areas.
- The student can reset these preferences without deleting official learning progress or saved Deyriva conversations.
- A separate opt-in allows the short Learning Twin summary to be used in that student's private Deyriva chats. The default is off.
- A **Talk to Deyriva** section embeds the existing private Deyriva text/voice chat directly in the Learning Twin. It reuses normal account checks, saved private conversations, microphone controls and server-side AI safeguards rather than creating a second chat engine.
- Suggested in-page prompts can be selected to prefill the chat composer; they do not send automatically. The embedded message bridge accepts only same-origin messages from its parent Learning Twin page.

### Data and privacy boundaries
- Reuses student_learning_settings, enrollments, course_lessons, lesson_progress, student_course_activity, quiz_attempts, quizzes, assignments and the student's own assignment_submissions.
- The Learning Twin summary is returned by dcds_get_my_learning_twin_context(). It is a SECURITY INVOKER function, takes no user ID argument, is executable by authenticated users only, and relies on existing row-level security for every underlying record.
- The function returns nothing unless the authenticated student has enabled deyriva_personalization_enabled.
- The Deyriva Development Edge Function calls this function with the signed-in user's JWT and includes the result only in that student's private AI request. A missing summary does not block ordinary tutoring.
- The summary excludes private chat transcripts, assignment submission text and URLs, reviewer feedback, support message content, payments, receipts, wallet data, referrals, payouts and every other student's records.
- Learner-entered goals and focus areas are untrusted preferences, not AI instructions. Lesson counts and quiz patterns are practice signals, not proof of mastery, ability, qualifications, job readiness or earning potential.
- Deyriva continues to enforce existing verified-contact, adult eligibility, provider and child-safety controls. This phase does not relax age restrictions for AI access.
- The Development Supabase project and Development Deyriva Edge Function only are updated. Production Supabase and Production Deyriva AI are unchanged.
- An administrator-only preview uses fictional sample data and a local-only opt-in simulator. It does not query student learning records or update student preferences. Registered admins can open it from the Admin Centre or Professional Learning administration.
- The administrator preview also includes a separate Talk to Deyriva button that opens the existing read-only administrator chat, subject to Deyriva's own account and adult-access checks. This administrator conversation does not receive fictional sample metrics or a student's Learning Twin context.

### Acceptance checks
1. A signed-out or unverified user cannot view the private Learning Twin.
2. Existing adult AI eligibility is checked before a student's learning data is loaded.
3. The Twin page reads only the signed-in student's own course, lesson, quiz and assignment records.
4. A student with the personalization switch off gets no Learning Twin summary in Deyriva chat.
5. Turning personalization on supplies only the short server-generated summary to that student's private Deyriva chat.
6. Another user's ID or browser-supplied summary cannot be used to retrieve another student's Learning Twin.
7. Submission text, submitted work URLs, private reviewer feedback, chat transcripts and payment/support records are not part of the summary.
8. Repeated quiz attempts are described as practice signals, never as ability scores or official grades.
9. Resetting preferences switches personalization off and preserves course activity and saved chats.
10. The page is included in the student dashboard, Learning Hub, Professional Learning Centre, Deyriva navigation and Capacitor mobile bundle.
11. Validate the Dev Edge Function version, RLS function privileges, SQL migration and branch preview before any production release.


## Phase 4 — Opportunity Radar

### Existing DCDS foundation reused
- Upgrades the Career & Mentorship Centre; does not create a duplicate opportunities marketplace.
- Reuses private career profiles, current administrator-curated opportunities, existing applications, mentor relationships and graduate outcomes.
- Reuses only the signed-in student's verified external credentials and completed, reviewed Reality Lab skill areas as evidence signals.

### Student Radar experience
- Displays active DCDS-curated internships, jobs, freelance roles, scholarships and apprenticeships with location/work mode, closing date, DCDS-checked source, organisation website and application instructions.
- Explains why a listing appears. Verified credentials and completed reviewed Reality Lab work are shown as **evidence alignment**; self-listed career-profile skills and interests remain **profile alignment**.
- Personal matching is optional and uses only the student's own career profile preferences: opportunity type, remote/on-site/hybrid mode and preferred locations. Students can still browse and save listings when personal matching is off.
- Students can search, filter, save/remove private opportunity bookmarks, continue to the existing DCDS application form and review their own submitted safety reports and DCDS resolution.
- Applications continue through the existing DCDS application workflow. Saving an interest on DCDS does not automatically submit an application to an employer.

### Administrator and safety experience
- Administrator listings include structured required skills and interest tags, remote/on-site/hybrid mode, official source URL, organisation website and private verification notes.
- The official source URL is required before publication; publication requires a DCDS verification timestamp and administrator identity.
- Student safety reports (suspected scam, requests for payment, misleading details, fake organisation, suspicious link, unsafe/discriminatory content or other) appear in a private admin review queue. Reviewers can set open/reviewing/resolved/dismissed and leave a private note for the reporting student.
- Student reports, saves and administrator verification notes are not exposed to other students or the public.

### Privacy and trust boundaries
- Opportunity matching reads only the current student's own career profile, own approved credential metadata, own Reality Lab submissions and their completed review/skill area, and published opportunity fields. It does not query another student's passport, application, private file or chat.
- The match is a discovery explanation, not an eligibility decision, skill score, mastery assessment or guarantee of employment, client work, scholarship or income.
- DCDS checks the official source and listing details before publishing, but students should independently verify organisations, never pay recruiters to secure an offer, and never share passwords or one-time codes.
- Development migration only: production remains unchanged until review, merge and deliberate release.

### Acceptance checks
1. A signed-out or unverified visitor cannot access the private student Career Centre.
2. A student can browse published opportunities; drafts and closed items stay hidden.
3. Personal matching is opt-in. When off, all published listings remain browseable and there are no personalised evidence/profile claims.
4. When enabled, the Radar distinguishes reviewed evidence from self-listed skills and explains each suggestion without a composite score.
5. A student can save/remove only their own opportunities and cannot see another student's saved list.
6. A student can report only a current published listing; reports are visible only to that student and registered DCDS administrators.
7. Admins can review reports and write a private resolution visible only to the reporting student and admins.
8. An opportunity cannot be published without a checked official source URL, verification time and verifying administrator.
9. Closing dates are interpreted using Africa/Lagos calendar dates for the student board.
10. Existing mentor requests, applications, outcome records and graduate consent behaviour remain unchanged.
11. Both Career Centre pages are included in the website and Capacitor mobile bundle; Node-based packaging must be run in the release environment.
12. Production Supabase remains unchanged until the review is approved.

## Phase 5 — Creator-to-Commerce Studio

Create a moderated catalogue for original digital products from the DCDS creator community. Product records capture a creator display name, description, category/type, display price and currency, optional HTTPS preview, ownership declaration, licence terms, refund terms and moderation history. Source files are stored in a private bucket, never in the public Creative Showcase bucket.

The first release is a catalogue and moderation preview:
- Only adults whose age eligibility has been reviewed and approved by DCDS may submit products.
- Under-18 students retain access to learning and the existing Creative Showcase, but seller registration is not enabled for them in this release. A separate guardian-controlled youth-commerce flow and legal review must exist before this restriction changes.
- DCDS administrators review source files, ownership declarations, licence terms and refund/support terms before publishing a listing.
- The public catalogue exposes only approved listing fields. Creator account UUIDs, age-review notes, ownership evidence and product file paths remain private.
- Checkout, customer downloads, creator payouts and financial ledger writes are disabled. Display prices are not purchase offers and no income is promised.
- Future product revenue, platform fees, affiliate commissions and creator credits must use distinct, auditable ledger events. The existing course-affiliate 60/40 split must not be assumed to apply to creator products.
- Do not activate checkout or payouts until provider verification, idempotent reconciliation, refunds, disputes, fraud controls, tax/legal requirements and administrator release tests are complete.

Implementation in this branch includes the student Creator Studio, admin moderation/eligibility workspace, private source-file storage policies, separate commerce ledger tables with restricted service-role access, and an explicit checkout/payout-off release state. Apply only to Development after SQL review; Production must remain unchanged until a separate release approval.

## Release discipline

Each phase should be delivered on its own feature branch and reviewed before production deployment. Reuse existing data and access controls where possible; add a database migration only when an actual missing capability is identified. Every schema change must include owner-aware RLS, explicit grants, rollback notes and verification in the connected development project before production rollout.
