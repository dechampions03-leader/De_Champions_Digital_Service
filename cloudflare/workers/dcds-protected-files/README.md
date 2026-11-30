# DCDS Protected Files Worker

Deploy this source as a separate Cloudflare Worker named `dcds-protected-files`.

## Production configuration

- R2 binding variable: `PROTECTED_BUCKET`
- R2 bucket: `dcds-protected-learning`
- Text variable: `SUPABASE_PUBLISHABLE_KEY`
- Value: the DCDS Production publishable key for Supabase project `qxsenflgaweeadvggnyp`.

This Worker only needs the `PROTECTED_BUCKET` R2 binding. The public media bucket belongs on the separate `dcds-public-media` Worker. Do not add a Supabase service-role key. The Worker forwards each signed-in user's own Supabase bearer token to Auth and PostgREST so existing Supabase RLS and role/enrolment checks remain in force.

## Supported private file routes

### Community and profile
- Avatar: `<user-uuid>/r2-avatar/<uuid>.<jpg|png|webp>` — 3 MiB.
- Project attachment: `<user-uuid>/r2-project/<uuid>.<jpg|png|webp>` — 5 MiB.
- Credential: `<user-uuid>/r2-credential/<uuid>.<pdf|jpg|png>` — 8 MiB.

### Payment receipt
- Receipt: `<order-uuid>/r2-receipt/<uuid>.<pdf|jpg|png|webp>` — 8 MiB.
- Administrator role is required.

### Assignment submissions
- Assignment file: `<user-uuid>/r2-assignment/<assignment-uuid>/<uuid>.<pdf|jpg|png|webp|mp4|webm|zip>` — 50 MiB.
- The Worker requires the signed-in user to own the path, the assignment to be published and visible under the user's RLS, an enrolment row for the assignment's course, and the existing due-date/late-submission rule.
- The file key is saved in the existing `assignment_submissions.submission_url` column. The original filename is stored in `original_file_name`.
- Administrator assessment pages and the student learning portal retrieve the object through the authenticated Worker route. The Worker checks the visible submission row before returning it.

### Course learning resources
- Course resource: `r2-course/<course-uuid>/<uuid>.<pdf|jpg|png|webp|mp4|webm|zip|docx|xlsx|pptx>` — 50 MiB.
- Upload and delete require a DCDS administrator.
- The file key is stored in the existing `course_materials.google_drive_url` column.
- Students can retrieve it only when their own Supabase RLS allows them to see the course material, which requires an enrolment in that course.
- Existing external share links continue to work unchanged.

## Security and media behavior

- All non-health endpoints require a signed-in, verified DCDS user.
- Student community uploads require active DCDS Community access.
- Payment receipts and course resource uploads require administrator access.
- Private GET/HEAD/DELETE requests require the appropriate owner, administrator, or enrolled-course RLS access.
- File uploads validate MIME/extension and initial file signature.
- Private response cache headers are `private, no-store`.
- GET supports byte-range requests for protected course-video playback.
- The first release caps assignment/course-resource uploads at 50 MiB. Larger uploads need a dedicated resumable R2 multipart flow.

## Legacy Supabase objects

The Worker does not bulk-migrate or delete existing Supabase private objects. Existing Supabase avatar, post, credential and payment-receipt objects continue through the current signed-URL fallback. Existing course resources stored as external share links also remain valid.

Do not delete old Supabase files until each object has been inventoried, copied, checksum/size verified, opened through the new private Worker under the correct account, and backed up.
