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

Design tokens (colour, type scale, radii, light and dark themes) are defined once in `app/(app)/app.css` and exposed as Tailwind utilities. Shared primitives are in `src/components/app/ui/`. Fonts are loaded in `app/layout.tsx`: Inter and Newsreader through `next/font/google` (fetched at build time and self-hosted) and Geist Mono from the `geist` package. `/admin` keeps the earlier `FolioApp` and its stylesheet, now `app/admin/admin.css`.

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

## Identity

The brand is "folio." (lowercase, with the full stop). Colours: Deep Acacia `#172F2C` (brand surfaces, primary actions), Living Sage `#C2D4B5` (selection, progress), African Copper `#D19A72` (deadlines and one emphasised word), Archive `#F0ECE2` (canvas), Obsidian `#222624` (text). Type: Newsreader for headlines (`font-display`, a variable serif drawn for the size it is set at), Inter for the interface, Geist Mono for dates, codes and marks (`eyebrow` for small uppercase labels). The phone app still bundles the earlier pair, Instrument Serif and IBM Plex Mono. Tokens live in `app/(app)/app.css`; the `side` class re-points them so anything inside a Deep Acacia surface (the sidebar, the session card on Today, the sign-in panel) picks the right contrast without its own colours. The logo mark in `AppRoot.tsx` and `public/icon.svg` is a vector redraw of the brand sheet, not the original artwork. The user-facing word for a space is "course".

## Study Loop

`src/components/workspace/learning.ts` holds the model: a course has concepts (from headings, the tutor, the student or a shared course) with prerequisites; every quiz answer, card rating, diagnostic answer and marked past-paper question is an `Attempt`; `masteryFor` turns attempts into an estimate with a range and says "not enough evidence" below four answers' worth; `planSession` builds one daily sitting (due cards, a short lesson, practice, wrap-up). Cards are scheduled with FSRS (`ts-fsrs`). Screens: `/session` (daily session and the 5-minute check), the course Progress tab (concept levels and the concept list editor), the Papers tab (sit a past paper under a timer; a mark is only shown when it was checked against a memo or set by the student), and `/listen` (lessons, summaries and cards read aloud with the device's voice).

## Courses Shared With A Class

A student can publish a course's name, code and concept list (never documents, notes or marks) and share a join code or link (`/join/<code>`). Whoever runs the course sets the tutor policy (open, guided, feedback only, off); it applies when the tutor is used from that course and is a classroom setting, not an enforcement mechanism. Members may opt in to sending anonymous practice results; the Class tab shows the owner per-concept bands only when at least ten learners have contributed. The AI-use record on the Class tab builds a self-reported statement from the device's activity log.

## Applications

`/applications` tracks jobs, internships, learnerships and bursaries: paste an advert to fill the fields (AI, with an offline parser as fallback), a kit of required documents linked to library files with a merged PDF pack, closing-date reminders on Today and in the Planner.

## Offline And Low Data

`public/sw.js` (registered in production only) caches static assets and pages already visited; it never caches `/api/` or `/admin`. Course files can be downloaded for offline reading from Settings; they are stored on the device outside the encrypted study data. Low-data mode skips thumbnails and opens documents as text.

## Motion and interaction

Motion is defined once in the Motion section of `app/(app)/app.css` and used through utilities, so screens do not write their own keyframes. No animation library is installed.

- Three speeds (`--fast` 120 ms, `--base` 180 ms, `--slow` 280 ms) and one family of curves (`--ease`, `--ease-soft`, `--spring`). Tailwind's `ease-out` and the default transition use the house curve; `ease-spring` overshoots slightly for small things.
- Entrances: `animate-in`, `animate-fade`, `animate-pop`, `animate-sheet`, `animate-slide-left`, `animate-slide-right`, `animate-flip`, `animate-toast`, and `stagger` on a container.
- Feedback: `animate-shake`, `animate-bump`, `animate-ring`, `animate-grow`, `animate-draw`, `caret`, `.typing-dots`, `skeleton`.
- Pointer response: `transition-ui`, `press`, `press-sm`, `lift`, `link-line`.
- Height: `collapse-y` with `data-open`, or the `Collapse` component.
- Menus, popovers and tooltips use the class `pop` and grow from the control that opened them. Dialogs use `sheet` with a `scrim` behind. Most dialogs here are unmounted the moment they close, so `useGhostExit` (in `ui/`) leaves a short-lived copy behind to play the exit; `ghostExit` does the same for the command palette and toasts.
- Shared pieces added for this: `SlideTabs` (underline slides to the active tab), `Segmented` (thumb slides), `Switch`, `Tick`, `Skeleton`, `SkeletonRows`, `Collapse`, `CountUp`, `Ring`, `CopyButton`, and `useSlider`, which measures the active child for any sliding indicator (the sidebar highlight uses it).
- A new screen rises into place: `Shell.tsx` animates the page wrapper when the route changes, except between the tabs of one course.
- `prefers-reduced-motion` turns every animation and transition off; the ghost copies and the page animation are skipped as well.
