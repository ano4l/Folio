# Folio on Vercel and Supabase

This is the active pilot deployment path. Vercel runs the Next.js web app and server routes; Supabase supplies PostgreSQL and the private `folio-documents` bucket. The unused Spring Boot/AWS scaffold has been removed from the working repository.

## 1. Create Supabase resources

1. Create a Supabase project in the intended region.
2. Run `supabase/migrations/202609080001_vercel_identity_and_vault.sql` in the SQL editor.
3. Confirm the five public tables exist, Row Level Security is enabled, and `folio-documents` is private.
4. Copy the project URL, publishable key, and service-role key. The service-role key is server-only and must never use a `NEXT_PUBLIC_` prefix.

Browser clients have no direct table policies. Vercel routes validate the Folio session and owner before using the service role. The publishable key is used only for signed browser-to-Storage upload.

Cross-device sync of notes, cards, quizzes and tasks needs `supabase/migrations/202612130003_workspace_sync.sql`, run the same way. It adds one table, `workspace_items`, with Row Level Security enabled and no client policies. Until it is applied the web app keeps study data on the device only and reports that in Settings; nothing else is affected.

## 2. Configure providers

1. Verify a sending domain in Resend and set `EMAIL_FROM` to an address on it.
2. For fast, free AI set a server-only `GROQ_API_KEY` (optionally `GROQ_MODEL`, default `llama-3.3-70b-versatile`); Groq then serves summaries, answers and quizzes first through its OpenAI-compatible endpoint. Groq free-tier limits are per model and per minute, so a rate-limited, failed or slow request moves straight to the next model in `GROQ_FALLBACK_MODELS` (default `openai/gpt-oss-120b,llama-3.1-8b-instant`) and then to OpenRouter when its key is also set; setting both keys gives the most reliable answers. Prompts are kept small for the same reason: summaries send at most 14,000 characters sampled across every page, and answers send at most 3,000 characters per source. Without a Groq key, set a server-only `OPENROUTER_API_KEY`; requests try `OPENROUTER_FAST_MODEL` (default `cohere/north-mini-code:free`) before the slower `openrouter/free` router, or `OPENROUTER_MODEL` first when it names a specific model. Answers stream as they are written. If no model responds, a question is answered with cited passages quoted from the documents and a document becomes ready with a labelled overview taken from its own text. Folio requests `data_collection=deny`. Set `OPENROUTER_ZDR=true` only with a compatible zero-retention endpoint; the free router configuration uses `false`. JSON generation requests compatible endpoints using `response_format` and `require_parameters` ([OpenRouter provider routing](https://openrouter.ai/docs/guides/routing/provider-selection)).
3. Generate `AUTH_OTP_PEPPER` with at least 32 random characters. Changing it invalidates outstanding codes.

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

A local build proves compilation only. The pilot is not ready until the migration, provider delivery, object isolation, and deployed flows above have been checked.
