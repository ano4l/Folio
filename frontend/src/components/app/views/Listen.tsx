"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import { API_URL } from "../../workspace/api";
import { newId, type Citation, type Lesson } from "../../workspace/models";
import { courseConcepts } from "../../workspace/learning";
import { listeningQueue, normalizeLanguage, type ListenItem } from "../../workspace/access";
import { useApp } from "../state";
import { Button, Card, Empty, Meter, Notice, Select, Spinner, cn } from "../ui";
import { Page } from "./docs";

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const KIND_LABEL = { lesson: "Lesson", summary: "Summary", card: "Revision card" } as const;
const VOICE_KEY = "folio-voice";

type Voice = { name: string; lang: string; local: boolean };

export default function Listen() {
  const app = useApp();
  const spaceId = useSearchParams().get("space");
  const space = app.data.spaces.find((item) => item.id === spaceId);
  const { data, update } = app;
  const rate = RATES.includes(data.preferences.speechRate ?? 1) ? (data.preferences.speechRate ?? 1) : 1;

  const documents = useMemo(
    () => (space ? app.documents.filter((doc) => space.documentIds.includes(doc.id)) : []),
    [app.documents, space],
  );
  const queue = useMemo<ListenItem[]>(
    () =>
      space
        ? listeningQueue(
            space,
            data.lessons,
            documents,
            data.cards.filter((card) => card.spaceId === space.id),
          )
        : [],
    [space, data.lessons, data.cards, documents],
  );

  const [supported, setSupported] = useState(true);
  useEffect(() => setSupported("speechSynthesis" in window), []);
  const [voices, setVoices] = useState<Voice[]>([]),
    [voiceName, setVoiceName] = useState(""),
    [playing, setPlaying] = useState(false),
    [index, setIndex] = useState(0),
    [segment, setSegment] = useState(0),
    [speechError, setSpeechError] = useState("");

  // The engine reads these through refs so callbacks never use stale values.
  const run = useRef(0),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    position = useRef({ i: 0, j: 0 }),
    queueRef = useRef(queue),
    rateRef = useRef(rate),
    voiceRef = useRef("");
  queueRef.current = queue;
  rateRef.current = rate;
  voiceRef.current = voiceName;

  useEffect(() => {
    if (!supported) return;
    const load = () =>
      setVoices(
        window.speechSynthesis
          .getVoices()
          .map((voice) => ({ name: voice.name, lang: voice.lang, local: voice.localService })),
      );
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    try {
      setVoiceName(localStorage.getItem(VOICE_KEY) || "");
    } catch {
      // Private mode: the device default voice is used.
    }
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, [supported]);

  const halt = useCallback(() => {
    run.current++;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (supported) window.speechSynthesis.cancel();
  }, [supported]);
  useEffect(() => halt, [halt]);
  useEffect(() => {
    // A different course starts from the top.
    halt();
    setPlaying(false);
    setIndex(0);
    setSegment(0);
    position.current = { i: 0, j: 0 };
  }, [spaceId, halt]);

  const speak = useCallback(
    (generation: number, i: number, j: number) => {
      if (generation !== run.current) return;
      const items = queueRef.current;
      const item = items[i];
      if (!item) {
        setPlaying(false);
        setIndex(0);
        setSegment(0);
        position.current = { i: 0, j: 0 };
        return;
      }
      const part = item.segments[j];
      if (!part) {
        speak(generation, i + 1, 0);
        return;
      }
      position.current = { i, j };
      setIndex(i);
      setSegment(j);
      const utterance = new SpeechSynthesisUtterance(part.text);
      utterance.rate = rateRef.current;
      const voice = window.speechSynthesis.getVoices().find((item) => item.name === voiceRef.current);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      }
      utterance.onend = () => {
        if (generation !== run.current) return;
        timer.current = setTimeout(() => speak(generation, i, j + 1), part.pause || 0);
      };
      utterance.onerror = (event) => {
        if (generation !== run.current || event.error === "canceled" || event.error === "interrupted") return;
        halt();
        setPlaying(false);
        setSpeechError("This device couldn't read that aloud. Try another voice.");
      };
      window.speechSynthesis.speak(utterance);
    },
    [halt],
  );

  const start = (i: number, j = 0) => {
    if (!supported || !queueRef.current[i]) return;
    halt();
    setSpeechError("");
    setPlaying(true);
    speak(run.current, i, j);
  };
  const pause = () => {
    halt();
    setPlaying(false);
  };
  const step = (delta: number) => {
    const next = Math.min(queue.length - 1, Math.max(0, position.current.i + delta));
    if (playing) start(next);
    else {
      position.current = { i: next, j: 0 };
      setIndex(next);
      setSegment(0);
    }
  };
  // Speed and voice apply from the next sentence; restart the current one now.
  const restartCurrent = () => {
    if (playing) start(position.current.i, position.current.j);
  };

  // Lesson generation
  const [making, setMaking] = useState<{ done: number; total: number; title: string } | null>(null),
    [makeNote, setMakeNote] = useState("");
  const stopMaking = useRef<AbortController | null>(null);
  useEffect(() => () => stopMaking.current?.abort(), []);

  const explainIn = normalizeLanguage(data.preferences.explainIn ?? data.preferences.language);
  const concepts = useMemo(() => (space ? courseConcepts(space, documents) : []), [space, documents]);
  const missing = useMemo(
    () => concepts.filter((concept) => !data.lessons.some((l) => l.spaceId === space?.id && l.conceptId === concept.id)),
    [concepts, data.lessons, space?.id],
  );

  const makeLessons = async () => {
    if (!space || making || !missing.length) return;
    const controller = new AbortController();
    stopMaking.current = controller;
    setMakeNote("");
    let made = 0,
      failed = 0,
      unavailable = false;
    for (let at = 0; at < missing.length && !controller.signal.aborted; at++) {
      const concept = missing[at];
      setMaking({ done: at, total: missing.length, title: concept.name });
      try {
        const response = await fetch(`${API_URL}/v1/ai/task`, {
          method: "POST",
          credentials: "include",
          signal: controller.signal,
          headers: { "Content-Type": "application/json", "X-Requested-With": "FolioWeb" },
          body: JSON.stringify({
            task: "lesson",
            concept: concept.name,
            documentIds: documents.map((doc) => doc.id),
            ...(explainIn !== "English" ? { explainIn } : {}),
            ...(space.shared ? { courseId: space.shared.id } : {}),
          }),
        });
        if (response.status === 503) {
          unavailable = true;
          break;
        }
        const body = (await response.json().catch(() => ({}))) as { text?: string; citations?: Citation[] };
        if (!response.ok || !body.text?.trim()) {
          failed++;
          continue;
        }
        const lesson: Lesson = {
          id: newId(),
          spaceId: space.id,
          conceptId: concept.id,
          title: concept.name,
          text: body.text,
          citations: body.citations,
          ...(explainIn !== "English" ? { language: explainIn } : {}),
          createdAt: new Date().toISOString(),
        };
        update((previous) => ({ ...previous, lessons: [...previous.lessons, lesson] }));
        made++;
      } catch {
        if (controller.signal.aborted) break;
        failed++;
      }
    }
    const stopped = controller.signal.aborted;
    stopMaking.current = null;
    setMaking(null);
    setMakeNote(
      unavailable
        ? `The tutor is unavailable right now. ${made ? `${made} lesson${made === 1 ? "" : "s"} saved before it stopped.` : "No lessons were made."} Try again later.`
        : `${stopped ? "Stopped. " : ""}${made} lesson${made === 1 ? "" : "s"} saved${failed ? `, ${failed} couldn't be made` : ""}.`,
    );
    if (made) app.log("Lessons made", "AI Queries", `${space.name}: ${made}`);
  };

  if (!space)
    return (
      <Page title="Listen" eyebrow="Courses">
        {data.spaces.length ? (
          <Card className="animate-fade divide-y divide-line">
            {data.spaces.map((item) => (
              <Link key={item.id} href={`/listen?space=${item.id}`} className="block px-4 py-3 text-base transition-colors duration-150 hover:bg-hover active:bg-selected">
                {item.name}
              </Link>
            ))}
          </Card>
        ) : (
          <Empty title="No courses yet">Add a course and its documents, then come back to listen to it.</Empty>
        )}
      </Page>
    );

  const item = queue[Math.min(index, Math.max(0, queue.length - 1))];
  const part = item?.segments[segment];
  return (
    <Page title="Listen" eyebrow={space.name} subtitle="Lessons, summaries and revision cards read aloud.">
      <div className="stagger flex max-w-2xl flex-col gap-4">
        <p className="text-sm text-ink-2">
          This uses your device&apos;s own voice. It keeps working offline once this page is open, as long as the voice
          you pick is installed on the device.
        </p>
        {!supported && (
          <Notice tone="amber">
            This browser can&apos;t read text aloud. Try Chrome or Safari, or use the text view of your documents.
          </Notice>
        )}
        {speechError && <Notice tone="amber">{speechError}</Notice>}

        {queue.length === 0 ? (
          <Empty title="Nothing to listen to yet">
            Saved lessons, document summaries and revision cards for this course appear here. Make lessons below, or
            add documents and cards.
          </Empty>
        ) : (
          <Card className="p-4">
            <p className="eyebrow">{item ? KIND_LABEL[item.kind] : ""}</p>
            <h2 key={item?.id} className="animate-fade mt-1 font-display text-lg">{item?.title}</h2>
            <p key={`${item?.id}:${segment}:${playing}`} className="animate-fade mt-2 min-h-12 text-base text-ink-2" aria-live="polite">
              {playing && part ? part.text : "Press play to start."}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button aria-label="Previous" disabled={!supported || index === 0} onClick={() => step(-1)}>
                <SkipBack size={15} />
              </Button>
              {playing ? (
                <Button variant="primary" onClick={pause} disabled={!supported}>
                  <Pause key="pause" size={15} className="animate-pop" />
                  Pause
                </Button>
              ) : (
                <Button variant="primary" disabled={!supported} onClick={() => start(position.current.i, position.current.j)}>
                  <Play key="play" size={15} className="animate-pop" />
                  Play
                </Button>
              )}
              <Button aria-label="Next" disabled={!supported || index >= queue.length - 1} onClick={() => step(1)}>
                <SkipForward size={15} />
              </Button>
              <span className="text-sm text-ink-3 tabular-nums">
                {Math.min(index + 1, queue.length)} of {queue.length}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <label className="flex items-center gap-2 text-sm text-ink-2">
                Speed
                <Select
                  aria-label="Speed"
                  value={String(rate)}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    update((previous) => ({ ...previous, preferences: { ...previous.preferences, speechRate: next } }));
                    rateRef.current = next;
                    restartCurrent();
                  }}
                >
                  {RATES.map((value) => (
                    <option key={value} value={value}>
                      {value}x
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex min-w-0 items-center gap-2 text-sm text-ink-2">
                Voice
                <Select
                  aria-label="Voice"
                  disabled={!voices.length}
                  value={voiceName}
                  onChange={(event) => {
                    setVoiceName(event.target.value);
                    voiceRef.current = event.target.value;
                    try {
                      localStorage.setItem(VOICE_KEY, event.target.value);
                    } catch {
                      // The choice lasts for this visit only.
                    }
                    restartCurrent();
                  }}
                >
                  <option value="">Device default</option>
                  {voices.map((voice) => (
                    <option key={voice.name} value={voice.name}>
                      {voice.name} ({voice.lang}
                      {voice.local ? ", on device" : ", online"})
                    </option>
                  ))}
                </Select>
              </label>
            </div>
          </Card>
        )}

        {queue.length > 0 && (
          <Card>
            <ul className="divide-y divide-line">
              {queue.map((entry, at) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    disabled={!supported}
                    onClick={() => start(at)}
                    className={cn(
                      "transition-ui flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-hover active:bg-selected disabled:opacity-60",
                      at === index && "bg-selected font-medium",
                    )}
                  >
                    <span className="w-24 shrink-0 text-xs text-ink-3 transition-colors duration-150">{KIND_LABEL[entry.kind]}</span>
                    <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="p-4">
          <h2 className="text-base font-medium">Lessons for this course</h2>
          <p className="mt-1 text-sm text-ink-2">
            {missing.length
              ? `${missing.length} of ${concepts.length} concepts have no saved lesson. Each one is written by the tutor from your documents, one at a time, and saved on this device${explainIn !== "English" ? ` in ${explainIn} (beta)` : ""}.`
              : concepts.length
                ? "Every concept in this course has a saved lesson."
                : "This course has no concepts yet. Add documents first."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {making ? (
              <>
                <Spinner size={14} />
                <span className="text-sm text-ink-2 tabular-nums">
                  {making.done + 1} of {making.total}: {making.title}
                </span>
                <Meter className="w-full" value={(making.done / making.total) * 100} />
                <Button size="sm" onClick={() => stopMaking.current?.abort()}>
                  <Square size={13} />
                  Stop
                </Button>
              </>
            ) : (
              <Button disabled={!missing.length || playing || !app.documents.length} onClick={() => void makeLessons()}>
                Make lessons for this course
              </Button>
            )}
          </div>
          {playing && !making && <p className="mt-2 text-xs text-ink-3">Pause playback to make lessons.</p>}
          {makeNote && <p key={makeNote} className="animate-pop mt-2 text-sm text-ink-2">{makeNote}</p>}
        </Card>
      </div>
    </Page>
  );
}
