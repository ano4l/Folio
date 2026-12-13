"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import { ArrowRight, BookOpenCheck, FileSearch, Fingerprint, NotebookPen, type LucideIcon } from "lucide-react";
import { API_URL } from "../workspace/api";
import type { User } from "../workspace/models";
import { AppProvider } from "./state";
import { Button, Field, Input, Notice, Spinner, TooltipProvider } from "./ui";
import Shell from "./Shell";

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_URL}/v1/auth/${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-Requested-With": "FolioWeb" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Something went wrong. Try again.");
  return data as T;
}

export function Wordmark({ size = 20 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className="flex items-center justify-center rounded-sm bg-accent font-display text-on-accent"
        style={{ width: size + 4, height: size + 4, fontSize: size * 0.72 }}
        aria-hidden
      >
        F
      </span>
      <span className="font-display leading-none" style={{ fontSize: size }}>
        Folio
      </span>
    </span>
  );
}

export default function AppRoot({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [checking, setChecking] = useState(true),
    [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/v1/auth/me`, { credentials: "include", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((value: User) => setUser(value))
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => controller.abort();
  }, []);

  const logout = useCallback(async () => {
    await fetch(`${API_URL}/v1/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: { "X-Requested-With": "FolioWeb" },
    }).catch(() => undefined);
    setUser(null);
  }, []);

  const registerPasskey = useCallback(() => {
    void (async () => {
      if (!browserSupportsWebAuthn()) {
        setNotice("This browser doesn't support passkeys.");
        return;
      }
      try {
        const options = await post<{ options: never; challengeId: string }>("passkey", {
          action: "register-options",
        });
        const registration = await startRegistration({ optionsJSON: options.options });
        await post("passkey", {
          action: "register-verify",
          challengeId: options.challengeId,
          response: registration,
        });
        setNotice("Passkey added. Use it next time you sign in.");
      } catch (problem) {
        setNotice(problem instanceof Error ? problem.message : "Passkey setup didn't finish.");
      }
    })();
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  if (checking) return <Splash label="Opening Folio" />;
  if (!user) return <SignIn onSignedIn={setUser} />;
  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={200}>
      <AppProvider
        key={user.id}
        user={user}
        logout={logout}
        registerPasskey={registerPasskey}
        fallback={(error) => <Splash label="Opening your workspace" error={error} />}
      >
        <Shell>{children}</Shell>
        {notice && (
          <div
            role="status"
            className="animate-in fixed bottom-4 left-1/2 z-[90] -translate-x-1/2 rounded-md bg-ink px-3 py-2 text-sm text-canvas shadow-pop"
          >
            {notice}
          </div>
        )}
      </AppProvider>
    </TooltipProvider>
  );
}

function Splash({ label, error }: { label: string; error?: string }) {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-canvas">
      <Wordmark size={26} />
      {error ? (
        <>
          <Notice>{error}</Notice>
          <Button onClick={() => window.location.reload()}>Try again</Button>
        </>
      ) : (
        <div className="flex items-center gap-2 text-sm text-ink-3">
          <Spinner size={14} />
          {label}
        </div>
      )}
    </div>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login"),
    [step, setStep] = useState<"credentials" | "code">("credentials"),
    [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [challengeId, setChallengeId] = useState(""),
    [destination, setDestination] = useState(""),
    [code, setCode] = useState(""),
    [wait, setWait] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const codeInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (step !== "code" || wait <= 0) return;
    const timer = setInterval(() => setWait((value) => value - 1), 1000);
    return () => clearInterval(timer);
  }, [step, wait]);
  useEffect(() => {
    if (step === "code") codeInput.current?.focus();
  }, [step]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const submit = () =>
    run(async () => {
      const result = await post<{ challengeId: string; destination: string; resendAfterSeconds?: number }>(
        mode,
        mode === "register" ? { displayName: name, email, password } : { email, password },
      );
      setChallengeId(result.challengeId);
      setDestination(result.destination);
      setWait(result.resendAfterSeconds || 60);
      setCode("");
      setStep("code");
    });
  const verify = (value = code) =>
    run(async () => {
      if (value.length < 6) throw new Error("Enter the 6-digit code from your email.");
      onSignedIn(await post<User>("verify", { challengeId, code: value }));
    });
  const resend = () =>
    run(async () => {
      const result = await post<{ challengeId: string; destination: string; resendAfterSeconds?: number }>(
        "resend",
        { challengeId },
      );
      setChallengeId(result.challengeId);
      setWait(result.resendAfterSeconds || 60);
      setCode("");
    });
  const passkey = () =>
    run(async () => {
      if (!browserSupportsWebAuthn()) throw new Error("This browser doesn't support passkeys.");
      const options = await post<{ options: never; challengeId: string }>("passkey", {
        action: "login-options",
        email,
      });
      const assertion = await startAuthentication({ optionsJSON: options.options });
      onSignedIn(
        await post<User>("passkey", {
          action: "login-verify",
          challengeId: options.challengeId,
          response: assertion,
        }),
      );
    });

  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <main className="flex flex-col justify-center px-6 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <Wordmark size={24} />
          {step === "credentials" ? (
            <form
              className="mt-10 flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <div>
                <h1 className="text-lg font-semibold">
                  {mode === "register" ? "Create your account" : "Sign in"}
                </h1>
                <p className="mt-1 text-base text-ink-2">
                  {mode === "register"
                    ? "Your workspace for course material, notes and revision."
                    : "Pick up where you left off."}
                </p>
              </div>
              {mode === "register" && (
                <Field label="Full name">
                  <Input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    autoComplete="name"
                    maxLength={120}
                    required
                  />
                </Field>
              )}
              <Field label="Email">
                <Input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@university.ac.za"
                  autoComplete="email"
                  required
                />
              </Field>
              <Field
                label="Password"
                hint={
                  mode === "register"
                    ? "You'll confirm your email with a one-time code."
                    : "You'll get a one-time code by email after your password."
                }
              >
                <Input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  required
                />
              </Field>
              <Notice>{error}</Notice>
              <Button type="submit" variant="primary" busy={busy}>
                {mode === "register" ? "Create account" : "Continue"}
                <ArrowRight size={15} />
              </Button>
              {mode === "login" && (
                <Button onClick={() => void passkey()} disabled={busy}>
                  <Fingerprint size={15} />
                  Sign in with a passkey
                </Button>
              )}
              <button
                type="button"
                className="text-sm text-ink-2 hover:text-ink"
                onClick={() => {
                  setMode(mode === "login" ? "register" : "login");
                  setError("");
                }}
              >
                {mode === "login" ? (
                  <>
                    New to Folio? <span className="font-medium text-accent">Create an account</span>
                  </>
                ) : (
                  <>
                    Already have an account? <span className="font-medium text-accent">Sign in</span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <form
              className="mt-10 flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void verify();
              }}
            >
              <div>
                <h1 className="text-lg font-semibold">Check your email</h1>
                <p className="mt-1 text-base text-ink-2">
                  Enter the 6-digit code sent to {destination || "your email"}.
                </p>
              </div>
              <Input
                ref={codeInput}
                value={code}
                onChange={(event) => {
                  const next = event.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(next);
                  if (next.length === 6) void verify(next);
                }}
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="Verification code"
                placeholder="000000"
                className="h-12 text-center font-mono text-lg tracking-[0.4em]"
              />
              <Notice>{error}</Notice>
              <Button type="submit" variant="primary" busy={busy}>
                Verify and continue
              </Button>
              <div className="flex items-center justify-between text-sm text-ink-2">
                <button type="button" className="hover:text-ink" onClick={() => setStep("credentials")}>
                  Back
                </button>
                <button
                  type="button"
                  className="font-medium text-accent disabled:text-ink-3"
                  disabled={wait > 0 || busy}
                  onClick={() => void resend()}
                >
                  {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
      <aside className="hidden border-l border-line bg-surface px-12 py-10 lg:flex lg:flex-col lg:justify-center">
        <div className="mx-auto max-w-md">
          <p className="font-display text-xl leading-tight">
            Everything for a course, open side by side.
          </p>
          <ul className="mt-8 flex flex-col gap-6">
            {(
              [
              [FileSearch, "Read the real document", "Highlight a passage and it links to your notes, with the page number kept."],
              [NotebookPen, "Notes that know their sources", "Write in blocks. Drop in a passage, a flashcard or a practice question."],
              [BookOpenCheck, "A tutor that cites the page", "Ask about what's open. Practise weak topics until they stop being weak."],
              ] as [LucideIcon, string, string][]
            ).map(([Icon, title, body]) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-sm bg-accent-soft text-accent">
                  <Icon size={16} />
                </span>
                <div>
                  <h2 className="text-base font-semibold">{title}</h2>
                  <p className="mt-0.5 text-base text-ink-2">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
