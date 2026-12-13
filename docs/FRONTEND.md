# Web App

The web app uses Next.js App Router, React, TypeScript and Tailwind CSS. Signed-in routes live in the `app/(app)/` route group: its layout mounts `src/components/app/AppRoot.tsx`, which handles sign-in and then renders the shell (`Shell.tsx`: spaces sidebar, top bar, resizable side pane and tutor dock). `/` redirects to `/today`.

| Route | View |
|---|---|
| `/today` | Review queue, deadlines, recently opened items, spaces |
| `/inbox` | Unfiled documents and dates that need confirming |
| `/library`, `/doc/[docId]` | All documents; PDF reader with highlights |
| `/s/[spaceId]/[tab]` | A course: overview, library, notes, practice, progress |
| `/s/[spaceId]/notes/[noteId]` | Block note editor |
| `/planner`, `/settings` | Tasks and calendar; account, sync and appearance |

Design tokens (colour, type scale, radii, light and dark themes) are defined once in `app/(app)/app.css` and exposed as Tailwind utilities. Shared primitives are in `src/components/app/ui/`. Fonts are bundled under `public/fonts/` or loaded from the `geist` package. `/admin` keeps the earlier `FolioApp` and its stylesheet, now `app/admin/admin.css`.

## API

Route handlers under `app/api/v1/` handle authentication, passkeys, documents, and AI requests. Server helpers in `lib/server/` manage sessions, provider calls, extraction, and evidence formatting.

Browser mutations send `X-Requested-With: FolioWeb`. Requests use the Folio session cookie; server routes check document ownership before reading or changing records. Provider credentials and the database service-role key stay on the server.

Uploads go directly to private storage using a signed upload URL. The API then extracts readable content and generates a summary. Upload activity remains visible while the user works elsewhere, with delayed retries for transient processing failures. Unreadable pages still need review.

Questions use stored document text and return source references. Quiz requests accept 3, 5 or 8 questions, difficulty and an optional focus topic. The server checks every question's choices, answer key, document identity and exact source excerpt before returning it. `OPENROUTER_QUIZ_MODEL` and `OPENROUTER_QUIZ_FALLBACK_MODEL` select quiz providers independently of the general AI model. A provider availability error permits one fallback within the same request timeout; authentication failures do not. Quizzes disable optional model reasoning to reserve the output budget for questions. Neither provider failure nor unsupported output is replaced with invented questions.

## Workspace

Each space holds a course's sources, notes, revision cards and practice history. Documents open in a pdf.js reader (`views/Reader.tsx`) with a selectable text layer; a selection can be highlighted, added to a note with its page link, sent to the tutor or turned into a card. Notes use BlockNote (`views/NoteView.tsx`) with three custom blocks: a linked passage, a flashcard and an inline practice quiz. The tutor dock asks about whatever is open and cites pages. Practice has scheduled card review (`workspace/study.ts`, an SM-2 style scheduler), multiple-choice quizzes and a mistake log; Progress shows per-topic accuracy from recorded answers. Topics are read from headings in the sources. Local PDF tools (merge, reorder, rotate, image/text/DOCX to PDF) run in the browser.

Document thumbnails are rendered from the first page on demand and kept in memory only.

## Client State And Sync

Original documents and their metadata come from the shared API. Spaces, notes, cards, quizzes, conversations, highlights, tasks and preferences are kept in account-bound, encrypted IndexedDB so the app opens immediately and tolerates a dropped connection.

The same records sync to the account through `GET`/`PUT /api/v1/workspace` (`workspace/sync-core.ts`, `useSync.ts`). Each record is a row in `workspace_items` with a server-assigned revision. A device pulls rows newer than its cursor, keeps its own version of any record it changed since the last confirmed sync, and uploads the differences. The device activity log is not synced. Until the `workspace_items` migration is applied the route answers 503 with `SYNC_UNAVAILABLE` and the app stays local-only, saying so in Settings.

The mobile client still keeps its own encrypted device workspace and does not use the sync route yet. Native scanning, biometric app lock, dictation and OS sharing remain platform-specific.

See [development](DEVELOPMENT.md), [deployment](VERCEL_SUPABASE.md), and [testing](TESTING.md).

