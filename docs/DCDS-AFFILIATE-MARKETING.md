# DCDS Affiliate Marketing Programme

## Product rules

- The Affiliate Marketing Programme is separate from the legacy DCDS Ambassador & Rewards Programme.
- Affiliates use their existing DCDS account.
- Standard activation is ₦3,000 for 12 months. Renewal is annual.
- The single designated Superintendent Admin is fee-exempt only when the server verifies the active owner-identity registry mapping, super-admin role, DCDS admin membership, and confirmed contact method.
- Every eligible course in `public.courses` appears in the affiliate marketplace.
- Every affiliate/course pair produces an individual tracked course URL.
- Course pages, checkout, payment verification, and student enrolment remain the existing DCDS academy path.
- DCDS receives 60%; the affiliate receives 40% of the actual amount recorded on a successful paid course order.
- Commission records are created from the verified payment ledger, not from a click or a client-provided amount.
- Refund/failed/reversed payment status reverses an unpaid commission record.
- Attribution window: 30 days. Last accepted click for the same affiliate, visitor and course refreshes the click window.
- Self-referral, expired, invalid, and already-used attribution is ignored; it never blocks a normal course purchase. A valid click may only be connected to one open or successful course order.
- No legacy ₦1,000 ambassador reward or ₦5,000 ambassador withdrawal threshold is reused.
- No automated payout or international withdrawal is promised by this release.

## Data model

- `dcds_affiliate_profiles`: unique affiliate code and annual membership state.
- `dcds_affiliate_membership_payments`: dedicated ₦3,000 NGN membership invoices and Flutterwave transaction reference.
- `dcds_affiliate_clicks`: course-specific 30-day attribution records.
- `orders.affiliate_click_id`: optional link from the existing course order to its originating affiliate click.
- `dcds_affiliate_commissions`: separate 40/60 commission ledger linked uniquely to the existing order.
- A payment trigger creates or reverses commission records when the existing `payments.status` changes.

## Edge functions

- `dcds-affiliate-portal`: verifies the DCDS session, initialises the protected affiliate profile, and returns the user's portal data and course catalogue.
- `dcds-affiliate-track-click`: accepts public visitor clicks and invokes the privileged database click RPC server-side; the RPC is executable only by `service_role`.
- `dcds-affiliate-start-membership`: creates the fixed-price 12-month membership checkout. The Superintendent Admin exemption is enforced again by the database.
- `dcds-affiliate-verify-membership`: verifies the Flutterwave transaction against the stored invoice and amount.
- Existing `create-payment`: accepts only an optional affiliate click ID; the database validates the click and attaches it to the normal order.
- Existing `flutterwave-webhook`: routes membership references to membership activation, while preserving the normal course and VTU payment flows.

## Website flow

Affiliate links take the customer to the existing DCDS homepage with a course slug and affiliate code. The homepage records the click through `dcds_affiliate_track_click`, highlights the selected course, and removes tracking parameters after successful capture. The click ID is retained locally and submitted to the existing course checkout. The database checks that the click belongs to the course, is within 30 days, the affiliate membership is active, and the buyer is not the affiliate.

## Deployment order — not executed by this branch

1. Review the migration and confirm a current database backup.
2. Apply the affiliate schema migration in the approved Supabase environment.
3. Deploy `dcds-affiliate-portal`, `dcds-affiliate-start-membership`, and `dcds-affiliate-verify-membership`.
4. Deploy the updated `create-payment` and `flutterwave-webhook` functions together with the schema.
5. Publish the website files after the backend is ready.
6. Run the acceptance checks below before public promotion.

Do not publish the HTML before the migration and Edge Functions exist; the affiliate features are intentionally coupled to the new backend objects.

## Acceptance checks

1. The designated Superintendent Admin opens the portal without a membership payment and receives the fee-exempt status.
2. A normal verified DCDS account sees the ₦3,000 activation gate and receives no affiliate links before payment confirmation.
3. A verified ₦3,000 NGN Flutterwave payment activates exactly 12 months of access; repeated webhook and return-page verification do not add a duplicate membership term.
4. The marketplace displays the live course catalogue from `public.courses`, not a second hard-coded list.
5. Each course generates a URL with its own course slug and affiliate code.
6. Opening a course link records a click and directs the customer to the existing course card.
7. The customer completes the existing checkout and receives the normal DCDS enrolment after payment verification.
8. A successful course payment creates one commission row at 40% affiliate / 60% DCDS based on the order's actual paid amount and currency.
9. Normal non-affiliate checkout creates no commission row.
10. Self-referral, expired membership, expired click, invalid course, and repeat attribution do not receive commission; the customer's ordinary course checkout remains available.
11. A failed/refunded/reversed payment reverses its unpaid commission.
12. Legacy ambassador referral and rewards data still work through `ambassador-rewards.html`.

## Decisions intentionally left for DCDS admin

- Minimum affiliate withdrawal amount.
- Payout schedule and payout provider.
- Exact admin approval/release process for commissions.
- Any special course exclusions or promotional discount treatment.

These items are not inferred from the older ambassador programme.
