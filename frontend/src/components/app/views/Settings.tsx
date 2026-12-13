"use client";
import { useState, type ReactNode } from "react";
import { Download, Fingerprint, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { emptyWorkspace } from "../../workspace/models";
import { activityCsv, download } from "../../workspace/exports";
import { useApp } from "../state";
import { useTheme, type Theme } from "../theme";
import { Button, Card, Dialog, Field, Input, Segmented, Select } from "../ui";
import { Page } from "./docs";

const LANGUAGES = ["English", "isiZulu", "isiXhosa", "Afrikaans", "Sesotho", "Setswana", "Sepedi", "Xitsonga", "Tshivenda", "siSwati", "isiNdebele"];

function Row({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-base font-medium">{title}</p>
        {detail && <p className="text-sm text-ink-2">{detail}</p>}
      </div>
      {children}
    </div>
  );
}

export default function Settings() {
  const app = useApp();
  const { theme, setTheme } = useTheme();
  const [wipe, setWipe] = useState(false),
    [typed, setTyped] = useState(""),
    [showAll, setShowAll] = useState(false);
  const { sync } = app;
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
      <div className="flex flex-col gap-6">
        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-2">Account</h2>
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
          <h2 className="mb-2 text-sm font-semibold text-ink-2">Preferences</h2>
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
            <Row title="Tutor language" detail="Explanations are written in this language. Quotes stay as they appear in the source.">
              <Select
                aria-label="Tutor language"
                value={app.data.preferences.language || "English"}
                onChange={(event) =>
                  app.update((previous) => ({
                    ...previous,
                    preferences: { ...previous.preferences, language: event.target.value },
                  }))
                }
              >
                {LANGUAGES.map((language) => (
                  <option key={language}>{language}</option>
                ))}
              </Select>
            </Row>
          </Card>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink-2">Your data</h2>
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
              detail="Documents are stored privately in your account. Study data is also kept encrypted in this browser so the app opens instantly and works through a dropped connection."
            />
            <Row
              title="Delete study data"
              detail="Removes every space, note, card, quiz, conversation, highlight and task. Documents stay in your library."
            >
              <Button className="text-danger" onClick={() => setWipe(true)}>
                Delete
              </Button>
            </Row>
          </Card>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-2">Activity on this device</h2>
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
                  <li key={item.id} className="flex items-baseline gap-3 px-4 py-2">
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
            This removes your spaces, notes, cards, quizzes, conversations, highlights and tasks from this device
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
