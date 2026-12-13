"use client";
import { useState, type ReactNode } from "react";
import type { Space, VaultDocument } from "../../workspace/models";
import { Download, Fingerprint, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { emptyWorkspace } from "../../workspace/models";
import { BETA_NOTE, EXPLAIN_LANGUAGES, formatMB, isBetaLanguage, normalizeLanguage } from "../../workspace/access";
import { cacheAvailable, downloadCourse, removeCourseDownload, useCourseDownload, useStorageEstimate } from "../offline";
import { activityCsv, download } from "../../workspace/exports";
import { useApp } from "../state";
import { useTheme, type Theme } from "../theme";
import { Button, Card, Dialog, Field, Input, Meter, Notice, Segmented, Select, Switch } from "../ui";
import { Page } from "./docs";


function Row({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-subtle/60">
      <div className="min-w-0 flex-1">
        <p className="text-base font-medium">{title}</p>
        {detail && <p className="text-sm text-ink-2 tabular-nums">{detail}</p>}
      </div>
      {children}
    </div>
  );
}

function SettingsLabel({ children }: { children: ReactNode }) {
  return <h2 className="eyebrow mb-2">{children}</h2>;
}

function CourseDownloadRow({
  space,
  documents,
  onChange,
}: {
  space: Space;
  documents: VaultDocument[];
  onChange: () => void;
}) {
  const app = useApp();
  const state = useCourseDownload(space);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null),
    [note, setNote] = useState("");
  const missing = documents.filter((doc) => doc.status === "Ready").length;
  const run = async () => {
    setNote("");
    try {
      const result = await downloadCourse(space, documents, (p) => setProgress({ done: p.done, total: p.total }));
      setNote(
        result.failed
          ? `${result.failed} file${result.failed === 1 ? "" : "s"} couldn't be saved. Try again when the connection is steadier.`
          : "Saved on this device.",
      );
      app.log("Course downloaded", "Document", space.name);
    } catch (problem) {
      setNote(problem instanceof Error ? problem.message : "The download didn't finish.");
    } finally {
      setProgress(null);
      onChange();
    }
  };
  return (
    <Row
      title={space.name}
      detail={
        progress
          ? `Saving file ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
          : state.saved
            ? `${state.saved} of ${state.total} files saved, ${formatMB(state.bytes)}${note ? `. ${note}` : ""}`
            : note || (missing ? `${missing} file${missing === 1 ? "" : "s"} to download` : "No documents in this course")
      }
    >
      <Button size="sm" busy={!!progress} disabled={!documents.length || !cacheAvailable()} onClick={() => void run()}>
        {state.saved && state.saved < state.total ? "Download the rest" : "Download"}
      </Button>
      {progress && <Meter className="w-full" value={(progress.done / Math.max(1, progress.total)) * 100} />}
      {state.saved > 0 && (
        <Button
          size="sm"
          className="text-danger hover:border-danger/40 hover:bg-danger-soft"
          disabled={!!progress}
          onClick={() => {
            void removeCourseDownload(space).then(() => {
              setNote("");
              onChange();
            });
          }}
        >
          Remove
        </Button>
      )}
    </Row>
  );
}

export default function Settings() {
  const app = useApp();
  const { theme, setTheme } = useTheme();
  const [wipe, setWipe] = useState(false),
    [typed, setTyped] = useState(""),
    [showAll, setShowAll] = useState(false);
  const { sync } = app;
  const [tick, setTick] = useState(0);
  const estimate = useStorageEstimate(tick);
  const lowData = !!app.data.preferences.lowData;
  const language = normalizeLanguage(app.data.preferences.explainIn ?? app.data.preferences.language);
  const syncText = {
    starting: "Connecting to your account.",
    syncing: "Syncing now.",
    synced: `Notes, cards, quizzes and tasks are saved to your account${sync.at ? `. Last synced ${new Date(sync.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : ""}.`,
    offline: "You're offline. Changes are saved on this device and sync when you reconnect.",
    unavailable:
      "Cloud sync isn't switched on for this server yet, so notes, cards and tasks are saved on this device only. Your documents are always stored in your account.",
  }[sync.status];
  const activity = showAll ? app.data.activity : app.data.activity.slice(0, 12);

  return (
    <Page title="Settings">
      <div className="stagger flex flex-col gap-6">
        <section>
          <SettingsLabel>Account</SettingsLabel>
          <Card className="divide-y divide-line">
            <Row title={app.user.displayName} detail={app.user.email}>
              <Button onClick={() => void app.logout()}>
                <LogOut size={15} />
                Sign out
              </Button>
            </Row>
            <Row
              title="Passkey"
              detail="Sign in with your fingerprint, face or device PIN instead of a password and emailed code."
            >
              <Button onClick={app.registerPasskey}>
                <Fingerprint size={15} />
                Add a passkey
              </Button>
            </Row>
            {app.user.isAdmin && (
              <Row title="Administration" detail="Manage accounts and review platform activity.">
                <Button onClick={() => (window.location.href = "/admin")}>
                  <ShieldCheck size={15} />
                  Open
                </Button>
              </Row>
            )}
          </Card>
        </section>

        <section>
          <SettingsLabel>Preferences</SettingsLabel>
          <Card className="divide-y divide-line">
            <Row title="Appearance">
              <Segmented<Theme>
                label="Appearance"
                value={theme}
                onChange={setTheme}
                options={[
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                  { value: "system", label: "System" },
                ]}
              />
            </Row>
            <Row
              title="Explain in my language (beta)"
              detail={isBetaLanguage(language) ? BETA_NOTE : "The tutor explains in this language. Course terms stay in English."}
            >
              <Select
                aria-label="Explain in"
                value={language}
                onChange={(event) =>
                  app.update((previous) => ({
                    ...previous,
                    preferences: { ...previous.preferences, explainIn: normalizeLanguage(event.target.value) },
                  }))
                }
              >
                {EXPLAIN_LANGUAGES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                    {item === "English" ? "" : " (Beta)"}
                  </option>
                ))}
              </Select>
            </Row>
          </Card>
        </section>

        <section>
          <SettingsLabel>Data and offline</SettingsLabel>
          <Card className="divide-y divide-line">
            <Row
              title="Low-data mode"
              detail="Skips document previews, opens documents as text, and loads the original pages only when you choose Pages. Nothing is downloaded automatically."
            >
              <Switch
                label="Low-data mode"
                checked={lowData}
                onChange={(value) =>
                  app.update((previous) => ({
                    ...previous,
                    preferences: { ...previous.preferences, lowData: value },
                  }))
                }
              />
            </Row>
            <Row
              title="Used on this device"
              detail={
                estimate
                  ? `${formatMB(estimate.usage)}${estimate.quota ? ` of about ${formatMB(estimate.quota)} available to Folio` : ""}. This includes study data, saved pages and downloaded files.`
                  : "This browser doesn't report how much space Folio uses."
              }
            />
            {!cacheAvailable() && (
              <div className="px-4 py-3">
                <Notice tone="amber">This browser can&apos;t save files for offline use.</Notice>
              </div>
            )}
            {app.data.spaces.length ? (
              app.data.spaces.map((space) => (
                <CourseDownloadRow
                  key={space.id}
                  space={space}
                  documents={app.documents.filter((doc) => space.documentIds.includes(doc.id))}
                  onChange={() => setTick((value) => value + 1)}
                />
              ))
            ) : (
              <p className="animate-fade px-4 py-3 text-sm text-ink-2">Courses you add appear here, so you can save their files for offline reading.</p>
            )}
          </Card>
        </section>

        <section>
          <SettingsLabel>Your data</SettingsLabel>
          <Card className="divide-y divide-line">
            <Row title="Sync" detail={syncText}>
              {sync.status !== "unavailable" && (
                <Button onClick={() => void sync.syncNow()} busy={sync.status === "syncing"}>
                  <RefreshCw size={15} />
                  Sync now
                </Button>
              )}
            </Row>
            <Row
              title="Where things are kept"
              detail="Documents are stored privately in your account. Study data is also kept encrypted in this browser so the app opens instantly and works through a dropped connection. Files you download for offline reading are stored on this device outside the encrypted study data; remove them above, or sign out on a shared device."
            />
            <Row
              title="Delete study data"
              detail="Removes every course, note, card, quiz, conversation, highlight and task. Documents stay in your library."
            >
              <Button className="text-danger hover:border-danger/40 hover:bg-danger-soft" onClick={() => setWipe(true)}>
                Delete
              </Button>
            </Row>
          </Card>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="eyebrow">Activity on this device</h2>
            <Button
              size="sm"
              variant="ghost"
              disabled={!app.data.activity.length}
              onClick={() =>
                download(new Blob([activityCsv(app.data.activity)], { type: "text/csv" }), "Folio activity.csv")
              }
            >
              <Download size={14} />
              Export CSV
            </Button>
          </div>
          <Card>
            {activity.length ? (
              <ul className="divide-y divide-line">
                {activity.map((item) => (
                  <li key={item.id} className="animate-fade flex items-baseline gap-3 px-4 py-2 transition-colors duration-150 hover:bg-subtle/60">
                    <span className="w-32 shrink-0 text-xs text-ink-3 tabular-nums">
                      {new Date(item.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </span>
                    <span className="text-base">{item.action}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-ink-2">{item.detail}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-sm text-ink-2">Uploads, questions and security events are listed here.</p>
            )}
          </Card>
          {app.data.activity.length > 12 && (
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer" : `Show all ${app.data.activity.length}`}
            </Button>
          )}
        </section>
      </div>

      <Dialog
        open={wipe}
        onClose={() => {
          setWipe(false);
          setTyped("");
        }}
        title="Delete all study data?"
        footer={
          <>
            <Button onClick={() => setWipe(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={typed.trim().toLowerCase() !== "delete"}
              onClick={() => {
                app.setPeek(null);
                app.update((previous) => ({ ...emptyWorkspace(), preferences: previous.preferences }));
                setWipe(false);
                setTyped("");
                app.toast("Study data deleted.");
              }}
            >
              Delete everything
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-base text-ink-2">
          <p>
            This removes your courses, notes, cards, quizzes, conversations, highlights and tasks from this device
            {sync.status === "unavailable" ? "." : " and from your account, so they disappear on your other devices too."}{" "}
            It can&apos;t be undone. Documents in your library are not affected.
          </p>
          <Field label="Type delete to confirm">
            <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoFocus />
          </Field>
        </div>
      </Dialog>
    </Page>
  );
}
