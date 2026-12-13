"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  ArrowUp,
  BookOpen,
  Download,
  Mic,
  MicOff,
  NotebookPen,
  PanelRightClose,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from "lucide-react";
import { API_URL } from "../workspace/api";
import { newId, type Citation, type Message } from "../workspace/models";
import { download } from "../workspace/exports";
import { BETA_NOTE, EXPLAIN_LANGUAGES, isBetaLanguage, normalizeLanguage, policyLine } from "../workspace/access";
import { AnswerMarkdown } from "../workspace/AnswerMarkdown";
import { useApp } from "./state";
import { QuizRunner, QuizSetup } from "./quiz";
import { Button, Confirm, CopyButton, IconButton, Select, cn } from "./ui";

type StreamEvent = {
  type: "delta" | "replace" | "done" | "error";
  text?: string;
  citations?: Citation[];
  message?: string;
};
type Recognition = {
  lang: string;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};
const PROMPTS = [
  ["Explain simply", "Explain simply: the main ideas here"],
  ["Teach me step by step", "Teach step by step: the main concepts here"],
  ["Summarise", "Summarise the key points as a short list"],
  ["Test my understanding", "Ask me one short-answer question about this material. Wait for my answer, then mark it against the source and tell me what I missed."],
] as const;

export default function Tutor() {
  const app = useApp();
  const pathname = usePathname();
  const routeDoc = pathname.match(/^\/doc\/([^/]+)/)?.[1] || null,
    routeSpace = pathname.match(/^\/s\/([^/]+)/)?.[1] || null;
  const openDoc = app.peek?.kind === "doc" ? app.peek.id : routeDoc;
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  useEffect(() => setPicked(undefined), [openDoc, routeSpace]);
  const documentId = picked === undefined ? openDoc : picked;
  const spaceId =
    routeSpace ||
    (documentId ? app.data.spaces.find((space) => space.documentIds.includes(documentId))?.id : null) ||
    null;
  const space = app.data.spaces.find((item) => item.id === spaceId);
  const doc = app.documents.find((item) => item.id === documentId);
  const key = `${spaceId || "vault"}:${documentId || "all"}`;
  const messages = useMemo(() => app.data.chats[key] || [], [app.data.chats, key]);
  const language = normalizeLanguage(app.data.preferences.explainIn ?? app.data.preferences.language);
  const policy = space?.shared?.policy;
  const policyOff = policy === "off";
  const policyText = policyLine(policy);

  const [input, setInput] = useState(""),
    [busy, setBusy] = useState<Record<string, boolean>>({}),
    [clear, setClear] = useState(false),
    [quizSetup, setQuizSetup] = useState(false),
    [quizId, setQuizId] = useState<string | null>(null),
    [listening, setListening] = useState(false),
    [explained, setExplained] = useState<Record<string, string>>({}),
    [rated, setRated] = useState<Record<string, "yes" | "no">>({});
  const controllers = useRef(new Map<string, { id: string; controller: AbortController }>()),
    recognition = useRef<Recognition | null>(null),
    log = useRef<HTMLDivElement>(null),
    box = useRef<HTMLTextAreaElement>(null),
    messagesRef = useRef(messages);
  messagesRef.current = messages;
  const { update, toast, log: record } = app;

  const sources = space
    ? app.documents.filter((item) => space.documentIds.includes(item.id))
    : app.documents;

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [messages.length, messages.at(-1)?.text, quizId]);
  useEffect(() => setQuizId(null), [key]);
  useEffect(
    () => () => {
      controllers.current.forEach((request) => request.controller.abort());
      recognition.current?.stop();
      window.speechSynthesis?.cancel();
    },
    [],
  );

  const changeMessage = useCallback(
    (conversation: string, id: string, edit: (message: Message) => Message) =>
      update((previous) => ({
        ...previous,
        chats: {
          ...previous.chats,
          [conversation]: (previous.chats[conversation] || []).map((message) =>
            message.id === id ? edit(message) : message,
          ),
        },
      })),
    [update],
  );

  const send = useCallback(
    async (question: string, target = { key, documentId }) => {
      const text = question.trim();
      if (!text || controllers.current.has(target.key)) return;
      if (policyOff) return;
      const conversation = target.key,
        id = newId(),
        requestId = newId(),
        controller = new AbortController();
      controllers.current.set(conversation, { id: requestId, controller });
      const history = (conversation === key ? messagesRef.current : [])
        .filter((message) => !message.error && !message.cancelled)
        .slice(-10)
        .map(({ role, text: body }) => ({ role, text: body }));
      update((previous) => ({
        ...previous,
        chats: {
          ...previous.chats,
          [conversation]: [
            ...(previous.chats[conversation] || []),
            { id: newId(), role: "user", text },
            { id, role: "assistant", text: "" },
          ],
        },
      }));
      setInput("");
      setBusy((previous) => ({ ...previous, [conversation]: true }));
      const live = () =>
        controllers.current.get(conversation)?.id === requestId && !controller.signal.aborted;
      let answer = "",
        done = false;
      const asked = language;
      const handle = (line: string) => {
        if (!line.trim() || !live()) return;
        const event = JSON.parse(line) as StreamEvent;
        if (event.type === "error") throw new Error(event.message || "The answer couldn't be completed.");
        if (event.type === "delta" || event.type === "replace") {
          answer = event.type === "replace" ? event.text || "" : answer + (event.text || "");
          changeMessage(conversation, id, (message) => ({ ...message, text: answer }));
        }
        if (event.type === "done") {
          done = true;
          changeMessage(conversation, id, (message) => ({
            ...message,
            citations: (event.citations || []).map((citation) => ({
              ...citation,
              documentId: String(citation.documentId),
              page: typeof citation.page === "number" && citation.page > 0 ? citation.page : null,
              excerpt: citation.excerpt || "",
            })),
          }));
        }
      };
      try {
        const response = await fetch(`${API_URL}/v1/ai/ask`, {
          method: "POST",
          credentials: "include",
          signal: controller.signal,
          headers: { "Content-Type": "application/json", "X-Requested-With": "FolioWeb" },
          body: JSON.stringify({
            question: text,
            documentId: target.documentId,
            // Without a chosen document the answer comes from this course only.
            ...(space && !target.documentId && sources.length
              ? { documentIds: sources.map((item) => item.id) }
              : {}),
            ...(space?.shared ? { courseId: space.shared.id } : {}),
            ...(asked !== "English" ? { explainIn: asked } : {}),
            history,
          }),
        });
        if (!response.ok || !response.body) {
          const details = await response.json().catch(() => ({}));
          if (response.status === 403 && details.code === "AI_POLICY_OFF" && space?.shared) {
            const courseId = space.id;
            update((previous) => ({
              ...previous,
              spaces: previous.spaces.map((item) =>
                item.id === courseId && item.shared
                  ? { ...item, shared: { ...item.shared, policy: "off" as const } }
                  : item,
              ),
            }));
            throw new Error(policyLine("off") || "The tutor is switched off for this course.");
          }
          throw new Error(details.message || "The tutor couldn't answer just now.");
        }
        const reader = response.body.getReader(),
          decoder = new TextDecoder();
        let pending = "";
        while (live()) {
          const { done: ended, value } = await reader.read();
          pending += decoder.decode(value || new Uint8Array(), { stream: !ended });
          const lines = pending.split("\n");
          pending = lines.pop() || "";
          for (const line of lines) handle(line);
          if (ended) {
            handle(pending);
            break;
          }
        }
        if (live() && (!done || !answer.trim()))
          throw new Error("The connection dropped before the answer finished. Try again.");
        if (live()) {
          record("Question answered", "AI Queries", doc?.title || "Library");
          if (asked !== "English") setExplained((previous) => ({ ...previous, [id]: asked }));
        }
      } catch (problem) {
        if (!live()) return;
        const message = problem instanceof Error ? problem.message : "The answer couldn't be completed.";
        changeMessage(conversation, id, (item) => ({ ...item, text: answer || message, error: true }));
      } finally {
        if (controllers.current.get(conversation)?.id === requestId) {
          controllers.current.delete(conversation);
          setBusy((previous) => ({ ...previous, [conversation]: false }));
        }
      }
    },
    [changeMessage, doc?.title, documentId, key, language, policyOff, record, sources, space, update],
  );

  // Questions sent from elsewhere (a selection in the reader, a practice prompt).
  const seedNonce = useRef(0);
  useEffect(() => {
    const seed = app.tutorSeed;
    if (!seed || seed.nonce === seedNonce.current) return;
    seedNonce.current = seed.nonce;
    if (seed.documentId !== undefined && seed.documentId !== documentId) {
      setPicked(seed.documentId);
      if (seed.send) {
        const space = routeSpace || app.data.spaces.find((item) => item.documentIds.includes(seed.documentId || ""))?.id;
        void send(seed.question, {
          key: `${space || "vault"}:${seed.documentId || "all"}`,
          documentId: seed.documentId,
        });
        return;
      }
    } else if (seed.send) {
      void send(seed.question);
      return;
    }
    setInput(seed.question);
    box.current?.focus();
  }, [app.tutorSeed, app.data.spaces, documentId, routeSpace, send]);

  const cancel = () => {
    controllers.current.get(key)?.controller.abort();
    controllers.current.delete(key);
    setBusy((previous) => ({ ...previous, [key]: false }));
    const last = messages.at(-1);
    if (last?.role === "assistant")
      changeMessage(key, last.id, (item) => ({ ...item, text: item.text || "Stopped.", cancelled: true }));
  };

  const voice = () => {
    if (recognition.current) {
      recognition.current.stop();
      recognition.current = null;
      setListening(false);
      return;
    }
    const browser = window as unknown as {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const Constructor = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Constructor) {
      toast("Voice input isn't available in this browser.");
      return;
    }
    const session = new Constructor();
    session.lang = "en-ZA";
    session.interimResults = true;
    recognition.current = session;
    session.onresult = (event) => {
      if (recognition.current === session)
        setInput(
          Array.from(event.results)
            .map((result) => result[0].transcript)
            .join(" "),
        );
    };
    const stop = () => {
      if (recognition.current === session) {
        recognition.current = null;
        setListening(false);
      }
    };
    session.onerror = stop;
    session.onend = stop;
    try {
      session.start();
      setListening(true);
    } catch {
      recognition.current = null;
      toast("Voice input couldn't start.");
    }
  };

  const working = !!busy[key];
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 border-b border-line pr-2 pl-3">
        <Sparkles size={15} className="text-accent" />
        <h2 className="flex-1 font-display text-lg">Tutor</h2>
        <IconButton
          label="Export conversation"
          disabled={!messages.length}
          onClick={() =>
            download(
              new Blob(
                [
                  messages
                    .map(
                      (message) =>
                        `## ${message.role === "user" ? "You" : "Folio"}\n\n${message.text}\n${(message.citations || [])
                          .map(
                            (citation) =>
                              `Source: ${citation.title}${citation.page ? `, page ${citation.page}` : " (page unavailable)"}\n${citation.excerpt}`,
                          )
                          .join("\n")}`,
                    )
                    .join("\n\n"),
                ],
                { type: "text/markdown" },
              ),
              "Folio conversation.md",
            )
          }
        >
          <Download size={15} />
        </IconButton>
        <IconButton label="Clear conversation" disabled={!messages.length} onClick={() => setClear(true)}>
          <Trash2 size={15} />
        </IconButton>
        <IconButton label="Close tutor" onClick={() => app.setTutorOpen(false)}>
          <PanelRightClose size={15} />
        </IconButton>
      </header>
      {policyText && (
        <p className={cn("border-b border-line px-3 py-1.5 text-xs", policyOff ? "text-danger" : "text-ink-2")}>
          {policyText}
        </p>
      )}
      <div className="flex flex-col gap-2 border-b border-line px-3 py-2">
        <Select
          className="w-full"
          aria-label="Ask about"
          value={documentId || ""}
          onChange={(event) => setPicked(event.target.value || null)}
        >
          <option value="">{space ? `All of ${space.name}` : "Everything in your library"}</option>
          {sources.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </Select>
        <div>
          <Select
            className="w-full"
            aria-label="Explain in"
            value={language}
            onChange={(event) =>
              update((previous) => ({
                ...previous,
                preferences: { ...previous.preferences, explainIn: normalizeLanguage(event.target.value) },
              }))
            }
          >
            {EXPLAIN_LANGUAGES.map((item) => (
              <option key={item} value={item}>
                {item === "English" ? "Explain in English" : `Explain in ${item} (Beta)`}
              </option>
            ))}
          </Select>
          {isBetaLanguage(language) && <p className="mt-1 text-xs text-ink-3">{BETA_NOTE}</p>}
        </div>
      </div>
      {quizId ? (
        <div className="scroll-area flex-1">
          <QuizRunner quizId={quizId} compact onClose={() => setQuizId(null)} onNew={() => setQuizSetup(true)} />
        </div>
      ) : (
        <>
          <div ref={log} className="scroll-area flex-1 px-3 py-3" aria-live="polite">
            {!messages.length && (
              <div className="animate-in flex h-full flex-col justify-end gap-3 pb-1">
                <div>
                  <p className="text-base font-semibold">
                    {doc ? `Ask about ${doc.title}` : space ? `Ask about ${space.name}` : "Ask about your material"}
                  </p>
                  <p className="mt-1 text-sm text-ink-2">
                    Answers come from your own sources and link to the page they used.
                  </p>
                </div>
                <div className="stagger flex flex-col gap-1.5">
                  {PROMPTS.map(([label, prompt]) => (
                    <button
                      key={label}
                      type="button"
                      disabled={policyOff}
                      onClick={() => void send(prompt)}
                      className="transition-ui press rounded-sm border border-line bg-surface px-2.5 py-2 text-left text-sm hover:border-accent hover:bg-accent-soft active:bg-selected disabled:opacity-50"
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={!doc || doc.status !== "Ready"}
                    onClick={() => setQuizSetup(true)}
                    className="transition-ui press rounded-sm border border-line bg-surface px-2.5 py-2 text-left text-sm hover:border-accent hover:bg-accent-soft active:bg-selected disabled:opacity-50"
                  >
                    Quiz me on this source
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-4">
              {messages.map((message, index) =>
                message.role === "user" ? (
                  <div
                    key={message.id}
                    className="animate-in max-w-[88%] self-end rounded-md rounded-br-sm bg-subtle px-3 py-2 text-base whitespace-pre-wrap"
                  >
                    {message.text}
                  </div>
                ) : (
                  <article key={message.id} className="animate-in group min-w-0">
                    {!message.text && working ? (
                      <p className="flex items-center gap-2 text-sm text-ink-3">
                        <span className="typing-dots" aria-hidden>
                          <i />
                          <i />
                          <i />
                        </span>
                        Reading your sources
                      </p>
                    ) : (
                      <div
                        className={cn(
                          "prose-folio",
                          message.error && "text-danger",
                          working && index === messages.length - 1 && !message.error && "caret",
                        )}
                      >
                        <AnswerMarkdown
                          text={message.text}
                          citations={message.citations}
                          openSource={app.showSource}
                        />
                      </div>
                    )}
                    {!!message.citations?.length && (
                      <div className="animate-fade mt-2 flex flex-col gap-1">
                        {message.citations.map((citation, at) => (
                          <button
                            key={`${citation.documentId}:${at}`}
                            type="button"
                            onClick={() => app.showSource(citation.documentId, citation.page)}
                            className="transition-ui press flex items-start gap-2 rounded-sm border border-line px-2 py-1.5 text-left hover:border-accent hover:bg-accent-soft active:bg-selected"
                          >
                            <BookOpen size={13} className="mt-0.5 shrink-0 text-accent" />
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-medium">
                                {citation.number ? `${citation.number}. ` : ""}
                                {citation.title}
                                {citation.page ? ` · p. ${citation.page}` : ""}
                              </span>
                              {citation.excerpt && (
                                <span className="clamp-2 text-xs text-ink-3">{citation.excerpt}</span>
                              )}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {explained[message.id] && !message.error && !message.cancelled && message.text && !(working && index === messages.length - 1) && (
                      <p className="mt-2 flex items-center gap-2 text-xs text-ink-3">
                        {rated[message.id] ? (
                          <span className="animate-pop">Thanks, noted.</span>
                        ) : (
                          <>
                            <span>Was this explanation clear?</span>
                            {(["yes", "no"] as const).map((answer) => (
                              <Button
                                key={answer}
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setRated((previous) => ({ ...previous, [message.id]: answer }));
                                  record("Language feedback", "AI Queries", `${explained[message.id]}: ${answer}`);
                                }}
                              >
                                {answer === "yes" ? "Yes" : "No"}
                              </Button>
                            ))}
                          </>
                        )}
                      </p>
                    )}
                    {message.text && !(working && index === messages.length - 1) && (
                      <div className="mt-1.5 flex items-center gap-0.5">
                        {(message.error || message.cancelled) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              const question = messages
                                .slice(0, index)
                                .reverse()
                                .find((item) => item.role === "user");
                              if (question) void send(question.text);
                            }}
                          >
                            <RotateCcw size={13} />
                            Retry
                          </Button>
                        )}
                        {!message.error && !message.cancelled && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                const citation = message.citations?.[0];
                                app.capture({
                                  text: message.text.replace(/\[SOURCE:\d+\]/g, "").trim(),
                                  documentId: citation?.documentId || documentId || "",
                                  documentTitle: citation?.title || doc?.title || "Personal note",
                                  sourcePage: citation?.page ?? null,
                                  spaceId: spaceId || undefined,
                                });
                              }}
                            >
                              <NotebookPen size={13} />
                              Add to note
                            </Button>
                            <CopyButton iconOnly text={message.text} onError={() => toast("Clipboard isn't available. Select the text to copy it.")}>
                              Copy
                            </CopyButton>
                            <IconButton
                              label="Read aloud"
                              onClick={() => {
                                if (!window.speechSynthesis) {
                                  toast("Read aloud isn't available in this browser.");
                                  return;
                                }
                                window.speechSynthesis.cancel();
                                window.speechSynthesis.speak(
                                  new SpeechSynthesisUtterance(message.text.replace(/\[SOURCE:\d+\]/g, "")),
                                );
                              }}
                            >
                              <Volume2 size={13} />
                            </IconButton>
                          </>
                        )}
                      </div>
                    )}
                  </article>
                ),
              )}
            </div>
          </div>
          <form
            className="border-t border-line p-2"
            onSubmit={(event) => {
              event.preventDefault();
              void send(input);
            }}
          >
            {messages.length > 0 && (
              <div className="animate-fade mb-2 flex gap-1.5 overflow-x-auto">
                {PROMPTS.slice(0, 3).map(([label, prompt]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={working || policyOff}
                    onClick={() => void send(input.trim() ? `${label}: ${input.trim()}` : prompt)}
                    className="transition-ui press h-6 shrink-0 rounded-full border border-line px-2 text-xs text-ink-2 hover:border-accent hover:text-accent disabled:opacity-50"
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!doc || doc.status !== "Ready"}
                  onClick={() => setQuizSetup(true)}
                  className="transition-ui press h-6 shrink-0 rounded-full border border-line px-2 text-xs text-ink-2 hover:border-accent hover:text-accent disabled:opacity-50"
                >
                  Quiz me
                </button>
              </div>
            )}
            <div className="flex items-end gap-1 rounded-md border border-line-strong bg-surface p-1 transition-[border-color,box-shadow] duration-150 focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_16%,transparent)]">
              <textarea
                ref={box}
                value={input}
                rows={Math.min(6, Math.max(1, input.split("\n").length))}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send(input);
                  }
                }}
                aria-label="Your question"
                disabled={policyOff}
                placeholder={
                  policyOff ? "The tutor is off for this course" : doc ? "Ask about this source" : "Ask about your material"
                }
                className="max-h-40 min-h-7 flex-1 resize-none bg-transparent px-2 py-1 text-base outline-none placeholder:text-ink-3"
              />
              <IconButton label={listening ? "Stop listening" : "Dictate"} onClick={voice} active={listening}>
                {listening ? <MicOff size={15} /> : <Mic size={15} />}
              </IconButton>
              {working ? (
                <IconButton label="Stop" onClick={cancel} className="bg-subtle">
                  <Square size={13} />
                </IconButton>
              ) : (
                <button
                  type="submit"
                  aria-label="Send"
                  disabled={policyOff || !input.trim()}
                  className="transition-ui press-sm flex size-7 items-center justify-center rounded-sm bg-accent text-on-accent hover:bg-accent-hover disabled:scale-90 disabled:opacity-40"
                >
                  <ArrowUp size={15} />
                </button>
              )}
            </div>
          </form>
        </>
      )}
      <QuizSetup
        open={quizSetup}
        onClose={() => setQuizSetup(false)}
        documentId={documentId}
        spaceId={spaceId || undefined}
        onCreated={setQuizId}
      />
      <Confirm
        open={clear}
        onClose={() => setClear(false)}
        title="Clear this conversation?"
        action="Clear"
        onConfirm={() => {
          cancel();
          update((previous) => ({ ...previous, chats: { ...previous.chats, [key]: [] } }));
          setClear(false);
        }}
      >
        Notes and cards you saved from it stay where they are.
      </Confirm>
    </div>
  );
}
