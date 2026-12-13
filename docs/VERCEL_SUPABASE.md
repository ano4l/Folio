# Folio on Vercel and Supabase

This is the active pilot deployment path. Vercel runs the Next.js web app and server routes; Supabase supplies PostgreSQL and the private `folio-documents` bucket. The unused Spring Boot/AWS scaffold has been removed from the working repository.

## 1. Create Supabase resources

1. Create a Supabase project in the intended region.
2. Run `supabase/migrations/202609080001_vercel_identity_and_vault.sql` in the SQL editor.
3. Confirm the five public tables exist, Row Level Security is enabled, and `folio-documents` is private.
4. Copy the project URL, publishable key, and service-role key. The service-role key is server-only and must never use a `NEXT_PUBLIC_` prefix.

Browser clients have no direct table policies. Vercel routes validate the Folio session and owner before using the service role. The publishable key is used only for signed browser-to-Storage upload.

Cross-device sync of notes, cards, quizzes and tasks needs `supabase/migrations/202612130003_workspace_sync.sql`, run the same way. It adds one table, `workspace_items`, with Row Level Security enabled and no client policies. Until it is applied the web app keeps study data on the device only and reports that in Settings; nothing else is affected.

Shared courses, class statistics, LMS launches and WhatsApp capture need `supabase/migrations/202612140005_courses.sql`, run the same way after the workspace sync migration. It adds six tables (`shared_courses`, `course_members`, `course_attempts`, `lti_platforms`, `whatsapp_links`, `whatsapp_captures`) and one function (`course_learner_means`, executable by the service role only), all with Row Level Security enabled and no client policies. Until it is applied `/api/v1/courses` answers 503 with `code: "COURSES_UNAVAILABLE"`, a `courseId` sent to the tutor is ignored, and LMS launches and WhatsApp stay off; documents, the tutor, quizzes, sign-in and sync are unaffected.

- A course's AI policy (`open`, `guided`, `feedback`, `off`) is applied to `/api/v1/ai/ask` and `/api/v1/ai/task` when the tutor is used from that course in Folio, that is, when the request names a course the caller has joined. It is a setting for an honest classroom, not an enforcement mechanism: a student determined to get around it can ask outside the course, because their documents are their own and are not tied to it, and the earlier conversation that `guided` relies on is supplied by the client. Do not describe it to lecturers as preventing misuse.
- Class statistics are deliberately coarse. For a concept that fewer than ten different learners have attempted, the people who run the course see nothing: no mean and no learner count. From ten learners up they see the mean rounded to the nearest 0.1, a band (`weak` below 0.5, `developing` from 0.5, `secure` from 0.8) and the learner count rounded down to a multiple of five. Students are never listed and the owner's and tutors' own attempts are left out. This stops an owner working out one student's score by comparing two readings. It does not stop an owner who joins nine accounts of their own to a course with one real student; Folio has no enrolment list to check members against.
- Limits: a course name and institution are at most 120 characters each, a course code at most 40; at most 60 concepts, each with an id and a name of at most 120 characters; at most 200 attempts per upload and 2,000 stored for one member of one course, after which uploads are refused with `code: "ATTEMPTS_FULL"`.
- There is no screen for making someone a tutor yet. Set it in SQL: `update public.course_members set role = 'tutor' where course_id = '…' and user_id = '…';`

## 2. Configure providers

1. Verify a sending domain in Resend and set `EMAIL_FROM` to an address on it.
2. For fast, free AI set a server-only `GROQ_API_KEY` (optionally `GROQ_MODEL`, default `llama-3.3-70b-versatile`); Groq then serves summaries, answers and quizzes first through its OpenAI-compatible endpoint. Groq free-tier limits are per model and per minute, so a rate-limited, failed or slow request moves straight to the next model in `GROQ_FALLBACK_MODELS` (default `openai/gpt-oss-120b,llama-3.1-8b-instant`) and then to OpenRouter when its key is also set; setting both keys gives the most reliable answers. Prompts are kept small for the same reason: summaries send at most 14,000 characters sampled across every page, and answers send at most 3,000 characters per source. Without a Groq key, set a server-only `OPENROUTER_API_KEY`; requests try `OPENROUTER_FAST_MODEL` (default `cohere/north-mini-code:free`) before the slower `openrouter/free` router, or `OPENROUTER_MODEL` first when it names a specific model. Answers stream as they are written. If no model responds, a question is answered with cited passages quoted from the documents and a document becomes ready with a labelled overview taken from its own text. Folio requests `data_collection=deny`. Set `OPENROUTER_ZDR=true` only with a compatible zero-retention endpoint; the free router configuration uses `false`. JSON generation requests compatible endpoints using `response_format` and `require_parameters` ([OpenRouter provider routing](https://openrouter.ai/docs/guides/routing/provider-selection)).
3. Generate `AUTH_OTP_PEPPER` with at least 32 random characters. Changing it invalidates outstanding codes, and unlinks every WhatsApp number (see below).

### Optional: LMS launch (LTI 1.3)

Off unless the server-only `LTI_STATE_SECRET` is set to at least 32 random characters and the courses migration is applied; otherwise `/api/v1/lti/*` answers 404. Folio supports a plain resource-link launch only. A valid launch does not sign anyone in and does not create an account: it redirects to `/join/<join code>` for the course linked to that platform, or to `/today` when none is linked. A rejected launch shows a plain page with no reason; the reason is in the server log.

1. In the LMS, register Folio as an LTI 1.3 tool with login initiation URL `https://<your origin>/api/v1/lti/login`, redirect and target link URL `https://<your origin>/api/v1/lti/launch`. No tool key set is needed.
2. Configure the tool to open in a new window (in Moodle: "Launch container: New window"). This is required, not a preference. The launch depends on a cookie set during login and read when the LMS posts back. Inside an LMS frame that is a third-party cookie, and browsers that block third-party cookies (Safari, Firefox, Brave, Chrome in Incognito and wherever third-party cookies are off) will not send it, so an embedded launch fails with "This launch could not be verified." Folio does not implement the LTI postMessage storage workaround.
3. Add the platform in the SQL editor, using the values the LMS shows (both URLs must be HTTPS):

```sql
insert into public.lti_platforms (issuer, client_id, auth_url, jwks_url, deployment_id, course_id)
values ('https://lms.example.edu', '<client id>', 'https://lms.example.edu/mod/lti/auth.php',
        'https://lms.example.edu/mod/lti/certs.php', '<deployment id>', '<shared course id, or null>');
```

One registration (issuer and client id) links to one shared course. Only one launch per browser can be in progress at a time: starting a second replaces the first.

### Optional: WhatsApp inbound messages

Off unless `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID` are all set (all server-only) and the courses migration is applied; otherwise `/api/v1/whatsapp` answers 404 to every method.

- `WHATSAPP_VERIFY_TOKEN`: any random string; enter the same value in Meta's webhook settings.
- `WHATSAPP_APP_SECRET`: the Meta app secret, used to verify the signature on every delivery.
- `WHATSAPP_TOKEN`: a WhatsApp Cloud API access token allowed to send from the number.
- `WHATSAPP_PHONE_ID`: the phone number id (digits), not the phone number.
- `WHATSAPP_DISPLAY_NUMBER` (optional): the number to show students, for example `+27 82 000 0000`.
- `WHATSAPP_GRAPH_VERSION` (optional, default `v23.0`): the Graph API version used to send replies. Check it is still supported by Meta before going live.

In the Meta app, set the webhook callback URL to `https://<your origin>/api/v1/whatsapp` and subscribe to the `messages` field. A student links a number by creating a code in Folio and sending `LINK <code>`; `DUE` replies with the number of revision cards due and the next three deadlines (this reads `workspace_items`, so it needs the sync migration); `UNLINK` removes the link; any other text is saved to their Folio inbox. The reply to `LINK` names the account by a masked email (`a***@example.com`) so that someone who was talked into sending another person's code can see it and send `UNLINK`. Folio only replies to messages it receives and never starts a conversation. Phone numbers, and WhatsApp's message ids (which contain the number), are stored only as hashes keyed with `AUTH_OTP_PEPPER`.

## 3. Run locally

Copy `.env.example` to `frontend/.env.local`, fill the values, then run:

```powershell
npm ci --prefix frontend
npm --prefix frontend run dev
```


## 4. Deploy on Vercel

1. Import this repository and leave its project root at the repository root; `vercel.json` builds `frontend`.
2. Add every `.env.example` value to the appropriate Preview and Production environments. Set `NEXT_PUBLIC_APP_URL` to the deployed HTTPS origin.
3. Deploy and run the verification checklist. Never paste the service-role key into browser code, source control, screenshots, or support messages.

## 5. Deployment verification

### Admin access

For a demonstration, open `/admin/demo` and use `admin.demo@example.com` with password `FolioDemo2026!`, or select **Use demo details** and **Open admin demo**. No OTP email is needed. The demo shows clearly labelled fictional accounts, sessions and AI activity with search, pagination and account filters. It runs from synthetic browser data and never creates a real account or Folio authentication session. **Exit demo** returns to the demo login; refreshing the page preserves the demo in the same browser tab. `/admin` also links to this demo.

Set the server-only `FOLIO_ADMIN_EMAILS` to `anotida@virtukey.co.za` (comma-separated for additional admins). The account must already exist, be verified, and complete normal OTP or passkey sign-in. Missing configuration grants nobody admin access. Configure this value separately for local, Preview and Production environments; deploy again after changing Vercel configuration.

Open `/admin`, or use **Admin** in the desktop sidebar or mobile account menu. Every `/api/v1/admin` request checks the current database session and allowlist, including expiry and revocation. A client-supplied role cannot grant access. Responses are private and uncached.

The read-only admin API reads explicit account, session and AI-activity columns. It never queries document tables/storage or returns passwords, session tokens, document titles/content, prompts, answers or excerpts. It needs no database migration or broader client policies.

Session history shows session creation, expiry and revocation; an active session is not proof that a person is online. Existing AI activity records cover recorded successful Ask AI answers and study quizzes. They exclude document summaries, unrecorded failures, provider retries, token counts and billing costs, so these counts must not be used as a complete provider usage ledger.

Verify 401 for signed-out requests, 403 for normal accounts, searchable/paginated users, user-filtered sessions/AI activity, and absence of private document/authentication fields before publishing.

- Register with a fresh address and confirm one OTP email arrives.
- Verify, sign out, and confirm password login requires a new OTP.
- Refresh after login and confirm the secure cookie restores the session.
- Upload a small synthetic PDF and confirm it appears in the private bucket below that user's UUID.
- Confirm a second account cannot list, delete, restore, or query the first account's documents.
- Confirm the assistant abstains before extraction and on unrelated questions.
- Confirm a failed or unsupported model response never becomes an uncited answer.
- Check Vercel logs for secrets or raw document/question content before enabling pilot traffic.
- After the courses migration: publish a course, join it from a second account with the code, and confirm that account cannot change the policy, cannot open `?view=class`, and gets 404 for a course it has not joined. Set the policy to `off` and confirm the tutor answers 403 when used from that course.
- If LMS launch is enabled: launch from the LMS and confirm it opens in a new window and lands on the join page without signing anyone in, and that a replayed or altered launch gets the plain rejection page.
- If WhatsApp is enabled: confirm Meta's webhook verification succeeds, a delivery with a wrong signature gets 401, and `LINK`, `DUE` and a plain text message each get the expected reply.

A local build proves compilation only. The pilot is not ready until the migration, provider delivery, object isolation, and deployed flows above have been checked.
