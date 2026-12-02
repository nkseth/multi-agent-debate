"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentTurnEntry, TranscriptEntry, Turn } from "../../../src/orchestrator/turn-schema";
import type { EpisodeSummary } from "../../../src/orchestrator/episode-memory";
import { avatarColorClass, avatarHash, initials } from "../../../src/personas/avatar";

type Status = "connecting" | "running" | "paused_for_user" | "complete";
type RosterEntry = { id: string; name: string };
type Caption = { name: string; text: string; concern?: string; stance?: Turn["stance"] };
type ListeningMode = "idle" | "listening" | "processing";

interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList;
  resultIndex: number;
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message: string;
}

interface SpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface SpeechRecognitionConstructor {
  new (): SpeechRecognition;
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

const STANCE_CLASS: Record<Turn["stance"], string> = {
  agree: "bg-success/15 text-success",
  disagree: "bg-danger/15 text-danger",
  partial: "bg-warning/15 text-warning",
};

const btnClass = (active: boolean) =>
  `inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
    active ? "bg-accent text-surface" : "bg-tile text-white hover:bg-tile-hover"
  }`;

export default function LiveSession({
  sessionId,
  pitch,
  roster,
  initialEpisodes,
}: {
  sessionId: string;
  pitch: string;
  roster: RosterEntry[];
  initialEpisodes: EpisodeSummary[];
}) {
  const [joined, setJoined] = useState(false);
  const [speechEnabled, setSpeechEnabled] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);

  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [status, setStatus] = useState<Status>("connecting");
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamKey, setStreamKey] = useState(0);

  const [calledOnId, setCalledOnId] = useState<string>("");
  const [directiveText, setDirectiveText] = useState("");
  const [directiveSubmitting, setDirectiveSubmitting] = useState(false);
  const [directiveError, setDirectiveError] = useState<string | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(true);

  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [caption, setCaption] = useState<Caption | null>(null);
  const [thinkingId, setThinkingId] = useState<string | null>(null);
  const [listenMode, setListenMode] = useState<ListeningMode>("idle");
  const panelBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelBodyRef.current?.scrollTo({ top: panelBodyRef.current.scrollHeight, behavior: "smooth" });
  }, [transcript]);

  const queueRef = useRef<
    { personaId: string; personaName: string; text: string; concern: string; stance: Turn["stance"] }[]
  >([]);
  const processingRef = useRef(false);
  const speechEnabledRef = useRef(true);
  const listenModeRef = useRef<ListeningMode>("idle");
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const pauseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    listenModeRef.current = listenMode;
  }, [listenMode]);

  useEffect(() => {
    speechEnabledRef.current = speechEnabled;
  }, [speechEnabled]);

  // Voice list loads async in most browsers — refresh once it's ready.
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      voicesRef.current = window.speechSynthesis.getVoices();
    };
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
  }, []);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
    };
  }, []);

  function supportsSpeechRecognition(): boolean {
    return typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function createRecognition(): SpeechRecognition | null {
    if (typeof window === "undefined") return null;
    const ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!ctor) return null;
    const rec = new ctor();
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    return rec;
  }

  function stopListening() {
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
  }

  function abortListening() {
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }
    setListenMode("idle");
  }

  function isEnglishVoice(voice: SpeechSynthesisVoice): boolean {
    const tag = (voice.lang || "en").toLowerCase();
    return tag.startsWith("en");
  }

  function voiceQualityScore(voice: SpeechSynthesisVoice): number {
    const name = voice.name.toLowerCase();
    const lang = (voice.lang || "").toLowerCase();
    let score = 0;
    // Indian English is the most familiar accent for the target audience.
    if (lang === "en-in" || /english \(india\)|\ben-in\b|hindi|india/.test(name)) score += 40;
    // Otherwise standard English.
    if (lang.startsWith("en")) score += 20;
    // Higher-quality bundled voices tend to sound less robotic.
    if (/google|microsoft|apple|samantha|karen|daniel|moira|ria|heera|ravi/.test(name)) score += 15;
    // Prefer neural / enhanced voices when labelled.
    if (/neural|enhanced|premium/.test(name)) score += 10;
    // Avoid obviously non-English names that slipped through.
    if (/francais|deutsch|español|italiano|português|русский|中文|日本語|한국어/.test(name)) score -= 50;
    return score;
  }

  function pickVoice(personaId: string): SpeechSynthesisVoice | undefined {
    const voices = voicesRef.current.filter(isEnglishVoice);
    if (voices.length === 0) return undefined;

    // Sort by quality (best first), then assign a stable, distinct voice per persona.
    const sorted = [...voices].sort((a, b) => voiceQualityScore(b) - voiceQualityScore(a));
    const index = avatarHash(personaId) % sorted.length;
    return sorted[index];
  }

  function readTurn(next: {
    personaId: string;
    personaName: string;
    text: string;
    concern: string;
    stance: Turn["stance"];
  }) {
    if (!speechEnabledRef.current || typeof window === "undefined" || !("speechSynthesis" in window)) {
      // No audio: hold the caption up for a beat proportional to length instead.
      setTimeout(advanceQueue, Math.min(7000, 1500 + next.text.length * 35));
      return;
    }

    // Stop any stray utterance and clear the queue so voices don't overlap.
    window.speechSynthesis.cancel();

    const voice = pickVoice(next.personaId);
    const basePitch = 0.95 + ((avatarHash(next.personaId) % 7) / 100) * 3; // 0.95 – 1.15
    const baseRate = 0.92;

    const speak = () => {
      const utterance = new SpeechSynthesisUtterance(next.text);
      utterance.voice = voice ?? null;
      utterance.lang = voice?.lang ?? "en-IN";
      utterance.pitch = basePitch;
      utterance.rate = baseRate;
      utterance.volume = 1;

      utterance.onend = () => {
        // Tiny pause between speakers so the audio does not sound clipped.
        setTimeout(advanceQueue, 180);
      };
      utterance.onerror = (event) => {
        // Retry once on common transient errors, then move on.
        if (event.error === "canceled" || event.error === "interrupted") {
          setTimeout(advanceQueue, 180);
          return;
        }
        console.warn("Speech synthesis error:", event.error);
        setTimeout(advanceQueue, 500);
      };

      window.speechSynthesis.speak(utterance);
    };

    // Chrome sometimes needs a moment after cancel() before speak() works reliably.
    setTimeout(speak, 50);
  }

  function advanceQueue() {
    const next = queueRef.current.shift();
    if (!next) {
      processingRef.current = false;
      setSpeakingId(null);
      setThinkingId(null);
      setCaption(null);
      return;
    }
    processingRef.current = true;
    setSpeakingId(null);
    setThinkingId(next.personaId);

    // Natural "thinking" beat before a panelist speaks, so the conversation
    // doesn't feel like a machine gun of generated text.
    const thinkDelay = 400 + (avatarHash(next.personaId) % 5) * 120; // 400 – 880 ms
    setTimeout(() => {
      setThinkingId(null);
      setSpeakingId(next.personaId);
      setCaption({ name: next.personaName, text: next.text, concern: next.concern, stance: next.stance });
      readTurn(next);
    }, thinkDelay);
  }

  function enqueueSpeech(
    personaId: string,
    personaName: string,
    text: string,
    concern: string,
    stance: Turn["stance"],
  ) {
    queueRef.current.push({ personaId, personaName, text, concern, stance });
    if (!processingRef.current) advanceQueue();
  }

  function startListening(target: "answer" | "directive") {
    if (!supportsSpeechRecognition()) return;

    // Barge-in: if a panelist is speaking, stop them immediately.
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      // Clear the current speech queue so the user takes the floor.
      queueRef.current = [];
      if (processingRef.current) {
        processingRef.current = false;
        setSpeakingId(null);
        setThinkingId(null);
      }
    }

    setListenMode("listening");

    const rec = createRecognition();
    if (!rec) return;
    recognitionRef.current = rec;

    let finalText = "";

    rec.onstart = () => {
      setListenMode("listening");
    };

    rec.onresult = (event: SpeechRecognitionEvent) => {
      if (pauseTimerRef.current) {
        window.clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = null;
      }

      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal && result[0]) {
          finalText += result[0].transcript;
        } else if (result[0]) {
          interim += result[0].transcript;
        }
      }

      const liveText = (finalText + interim).trim();
      if (liveText) {
        setCaption({ name: "You", text: liveText });
        setSpeakingId("__user__");
      }

      if (target === "answer") {
        setAnswer(liveText);
      } else {
        setDirectiveText(liveText);
      }

      // Auto-submit after 1.5 seconds of silence.
      pauseTimerRef.current = window.setTimeout(() => {
        rec.stop();
      }, 1500);
    };

    rec.onerror = (event: SpeechRecognitionErrorEvent) => {
      // no-speech, aborted, and network are common in automated tests or
      // when the mic is unavailable. Don't surface them as user-facing errors.
      if (event.error !== "no-speech" && event.error !== "aborted" && event.error !== "network") {
        console.warn("Speech recognition error:", event.error);
      }
      setListenMode("idle");
    };

    rec.onend = () => {
      setListenMode("processing");
      setSpeakingId(null);
      const trimmed = finalText.trim();
      if (trimmed) {
        if (target === "answer") {
          setAnswer(trimmed);
          // Programmatically submit the answer form.
          const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
          handleAnswerSubmit(fakeEvent);
        } else {
          setDirectiveText(trimmed);
          const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
          handleDirectiveSubmit(fakeEvent);
        }
      } else {
        setListenMode("idle");
      }
      if (pauseTimerRef.current) {
        window.clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = null;
      }
    };

    try {
      rec.start();
    } catch {
      setListenMode("idle");
    }
  }

  useEffect(() => {
    if (!joined) return;
    setStatus("running");
    const es = new EventSource(`/api/sessions/${sessionId}/stream`);
    // A fresh connection replays the full history near-instantly (no delay
    // between backlog sends server-side); only turns arriving after that
    // initial burst reflect real generation time. Use that gap to tell
    // "history" from "actually happening now" so we don't re-speak the
    // whole debate out loud on every reconnect.
    const openedAt = Date.now();

    const entriesThisConnection: TranscriptEntry[] = [];
    setTranscript([]);

    es.addEventListener("turn", (e: MessageEvent) => {
      const entry: TranscriptEntry = JSON.parse(e.data);
      entriesThisConnection.push(entry);
      setTranscript([...entriesThisConnection]);

      const isReplay = Date.now() - openedAt < 1000;
      // Don't speak over the user while they are holding the mic.
      if (!isReplay && entry.type === "agent_turn" && listenModeRef.current === "idle") {
        enqueueSpeech(
          entry.personaId,
          entry.personaName,
          entry.turn.message,
          entry.turn.concern,
          entry.turn.stance,
        );
      }
    });

    es.addEventListener("end", (e: MessageEvent) => {
      const data = JSON.parse(e.data) as { status: Status; pendingQuestion: string | null };
      setStatus(data.status);
      setPendingQuestion(data.pendingQuestion);
      es.close();
    });

    es.onerror = () => {
      es.close();
    };

    return () => es.close();
  }, [sessionId, streamKey, joined]);

  async function handleAnswerSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await fetch(`/api/sessions/${sessionId}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answer }),
    });
    setSubmitting(false);

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Failed to submit answer");
      return;
    }

    setCaption({ name: "You", text: answer });
    setSpeakingId("__user__");
    setListenMode("idle");
    setTimeout(() => {
      setSpeakingId((id) => (id === "__user__" ? null : id));
      setCaption((c) => (c?.name === "You" ? null : c));
    }, 2500);

    setAnswer("");
    setPendingQuestion(null);
    setStatus("running");
    setStreamKey((k) => k + 1);
  }

  async function handleDirectiveSubmit(e: React.FormEvent) {
    e.preventDefault();
    setDirectiveError(null);
    setDirectiveSubmitting(true);
    const calledOnName = roster.find((p) => p.id === calledOnId)?.name;
    const res = await fetch(`/api/sessions/${sessionId}/direct`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: directiveText, personaId: calledOnId || null }),
    });
    setDirectiveSubmitting(false);

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setDirectiveError(body.error ?? "Failed to send");
      return;
    }

    setCaption({ name: calledOnName ? `You (to ${calledOnName})` : "You", text: directiveText });
    setSpeakingId("__user__");
    setListenMode("idle");
    setTimeout(() => {
      setSpeakingId((id) => (id === "__user__" ? null : id));
      setCaption((c) => (c?.text === directiveText ? null : c));
    }, 2500);

    setDirectiveText("");
  }

  if (!joined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,_var(--color-surface-2),_var(--color-surface))] p-6">
        <div className="w-full max-w-md rounded-3xl border border-line bg-surface-2/80 p-8 text-center shadow-2xl backdrop-blur">
          <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/10 text-2xl">
            🎙️
          </div>
          <h2 className="mb-2 text-xl font-semibold">Ready to join the panel?</h2>
          <p className="mb-6 text-sm leading-relaxed text-muted italic">&ldquo;{pitch}&rdquo;</p>
          <div className="mb-6 flex flex-wrap justify-center gap-2">
            {roster.map((p) => (
              <div
                key={p.id}
                title={p.name}
                className={`flex h-11 w-11 items-center justify-center rounded-full text-sm font-semibold text-surface shadow-sm ${avatarColorClass(p.id)}`}
              >
                {initials(p.name)}
              </div>
            ))}
          </div>
          <label className="mb-6 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-surface p-3 text-sm text-muted transition-colors hover:border-muted-2">
            <input
              type="checkbox"
              checked={speechEnabled}
              onChange={(e) => setSpeechEnabled(e.target.checked)}
              className="accent-accent h-4 w-4"
            />
            Let panelists speak out loud
          </label>
          <button
            onClick={() => setJoined(true)}
            className="w-full rounded-full bg-accent px-8 py-2.5 text-sm font-semibold text-surface shadow-lg shadow-accent/20 transition-transform hover:bg-accent-2 active:scale-[0.98]"
          >
            Join meeting
          </button>
        </div>
      </div>
    );
  }

  const lastAsking = [...transcript]
    .reverse()
    .find((e): e is AgentTurnEntry => e.type === "agent_turn" && e.turn.action === "ask_user");

  function lastTurnFor(personaId: string): Turn | undefined {
    return [...transcript]
      .reverse()
      .find((e): e is AgentTurnEntry => e.type === "agent_turn" && e.personaId === personaId)?.turn;
  }

  const canSpeak = supportsSpeechRecognition();

  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,_var(--color-surface-2),_var(--color-surface))]">
      <header className="flex items-center justify-between border-b border-line bg-surface-2/50 px-5 py-3 backdrop-blur">
        <div className="flex min-w-0 items-center gap-3">
          <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-sm font-bold text-accent sm:flex">
            P
          </div>
          <h1 className="truncate text-sm font-medium text-muted">{pitch}</h1>
        </div>
        {status !== "complete" && (
          <span className="flex shrink-0 items-center gap-2 rounded-full border border-danger/30 bg-danger/10 px-2.5 py-1 text-xs font-semibold text-danger">
            <span className="h-2 w-2 animate-pulse rounded-full bg-danger" /> LIVE
          </span>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
          <div className="flex flex-wrap content-center justify-center gap-4">
            {roster.map((p) => {
              const turn = lastTurnFor(p.id);
              const isSpeaking = speakingId === p.id;
              const isCalledOn = calledOnId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  title={status === "running" ? `Call on ${p.name}` : p.name}
                  onClick={() => setCalledOnId((id) => (id === p.id ? "" : p.id))}
                  disabled={status !== "running"}
                  className={`group relative flex aspect-video w-full max-w-56 min-w-40 flex-1 basis-44 flex-col items-center justify-center rounded-2xl border-2 bg-tile text-left shadow-sm transition-all disabled:cursor-default ${
                    isSpeaking
                      ? "border-accent shadow-[0_0_24px_rgba(106,167,255,0.22)]"
                      : isCalledOn
                        ? "border-accent/70"
                        : "border-transparent hover:border-muted-2 hover:bg-tile-hover"
                  }`}
                >
                  {turn && (
                    <span
                      className={`absolute top-3 right-3 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${STANCE_CLASS[turn.stance]}`}
                    >
                      {turn.stance}
                    </span>
                  )}
                  <div
                    className={`relative flex h-18 w-18 items-center justify-center rounded-full text-2xl font-semibold text-surface shadow-md transition-transform ${avatarColorClass(p.id)} ${isSpeaking ? "scale-105" : "group-hover:scale-[1.02]"}`}
                  >
                    {initials(p.name)}
                    {isSpeaking && (
                      <span className="absolute inset-0 rounded-full border-2 border-white/30 animate-ping" />
                    )}
                  </div>
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between rounded-lg bg-black/55 px-2.5 py-1.5 text-xs backdrop-blur">
                    <span className="truncate font-medium text-white">{p.name}</span>
                    {isSpeaking ? (
                      <span className="flex h-4 items-end gap-0.5">
                        {[0.5, 0.8, 0.6, 0.9, 0.7].map((h, i) => (
                          <span
                            key={i}
                            className="w-0.5 rounded-full bg-success animate-sound-bar"
                            style={{ height: `${h * 16}px`, animationDelay: `${i * 80}ms` }}
                          />
                        ))}
                      </span>
                    ) : thinkingId === p.id ? (
                      <span className="flex h-4 items-center gap-1 text-muted-2">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-2" style={{ animationDelay: "0ms" }} />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-2" style={{ animationDelay: "150ms" }} />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-2" style={{ animationDelay: "300ms" }} />
                      </span>
                    ) : (
                      <span className="h-2 w-2 rounded-full bg-muted-2" />
                    )}
                  </div>
                </button>
              );
            })}
            <div
              className={`relative flex aspect-video w-full max-w-56 min-w-40 flex-1 basis-44 flex-col items-center justify-center rounded-2xl border-2 bg-tile shadow-sm transition-all ${
                speakingId === "__user__" || status === "paused_for_user"
                  ? "border-accent shadow-[0_0_24px_rgba(106,167,255,0.22)]"
                  : "border-transparent"
              }`}
            >
              <div className="flex h-18 w-18 items-center justify-center rounded-full bg-muted-2 text-2xl font-semibold text-surface shadow-md">
                You
              </div>
              <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-lg bg-black/55 px-2.5 py-1.5 text-xs backdrop-blur">
                <span
                  className={`h-2 w-2 rounded-full ${speakingId === "__user__" ? "bg-success" : status === "paused_for_user" ? "bg-warning" : "bg-muted-2"}`}
                />
                <span className="font-medium text-white">
                  {status === "paused_for_user" ? "Your turn" : "You"}
                </span>
              </div>
            </div>
          </div>

          <div className="mx-auto w-full max-w-3xl rounded-2xl border border-line bg-surface-2/70 px-6 py-5 shadow-lg backdrop-blur">
            {caption ? (
              <>
                <div className="mb-2 flex items-center gap-2.5">
                  <span className="font-semibold text-accent">{caption.name}</span>
                  {caption.stance && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${STANCE_CLASS[caption.stance]}`}
                    >
                      {caption.stance}
                    </span>
                  )}
                  {speakingId && speakingId !== "__user__" && (
                    <span className="ml-auto flex h-4 items-end gap-0.5">
                      {[0.5, 0.8, 0.6, 0.9, 0.7].map((h, i) => (
                        <span
                          key={i}
                          className="w-0.5 rounded-full bg-success animate-sound-bar"
                          style={{ height: `${h * 16}px`, animationDelay: `${i * 80}ms` }}
                        />
                      ))}
                    </span>
                  )}
                  {listenMode === "listening" && (
                    <span className="ml-auto flex items-center gap-1.5 text-xs font-medium text-success">
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-success" />
                      </span>
                      Listening
                    </span>
                  )}
                </div>
                <p className="text-[15px] leading-7">{caption.text}</p>
                {caption.concern && (
                  <p className="mt-3 border-l-2 border-accent/40 pl-3 text-sm text-muted italic">
                    Concern: {caption.concern}
                  </p>
                )}
              </>
            ) : (
              <p className="text-center text-sm text-muted-2">
                {status === "complete"
                  ? "The debate has ended."
                  : status === "paused_for_user"
                    ? "Waiting for your answer below…"
                    : "Waiting for the next speaker…"}
              </p>
            )}
          </div>

          <section className="mx-auto w-full max-w-3xl rounded-2xl border border-line bg-surface-2/70 shadow-lg backdrop-blur">
            <button
              type="button"
              onClick={() => setMemoryOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
              aria-expanded={memoryOpen}
            >
              <span>
                <span className="flex items-center gap-2 text-sm font-semibold text-white">
                  <span className="h-2 w-2 rounded-full bg-success" />
                  Session memory
                </span>
                <span className="mt-1 block text-xs text-muted">
                  {initialEpisodes.length > 0
                    ? `${initialEpisodes.length} round${initialEpisodes.length === 1 ? "" : "s"} carried into every panelist's context`
                    : "Memory will be created after the first full round"}
                </span>
              </span>
              <span className="text-xs text-muted-2">{memoryOpen ? "Hide" : "Show"}</span>
            </button>
            {memoryOpen && initialEpisodes.length > 0 && (
              <div className="border-t border-line px-5 py-4">
                {initialEpisodes.map((episode, index) => (
                  <div key={index} className={index > 0 ? "mt-5 border-t border-line pt-5" : ""}>
                    <p className="mb-3 text-[11px] font-semibold tracking-[0.16em] text-accent uppercase">
                      Round {index + 1} memory
                    </p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <p className="mb-2 text-xs font-semibold text-muted">Themes</p>
                        <p className="text-sm leading-relaxed text-white/80">
                          {episode.themes.join(" · ") || "No themes captured yet"}
                        </p>
                      </div>
                      <div>
                        <p className="mb-2 text-xs font-semibold text-muted">Open disagreements</p>
                        <p className="text-sm leading-relaxed text-white/80">
                          {episode.openDisagreements.map((item) => item.topic).join(" · ") || "None recorded"}
                        </p>
                      </div>
                    </div>
                    {episode.keyClaims.length > 0 && (
                      <div className="mt-4 space-y-2">
                        <p className="text-xs font-semibold text-muted">Key claims</p>
                        {episode.keyClaims.map((claim, claimIndex) => (
                          <p key={claimIndex} className="border-l-2 border-accent/40 pl-3 text-sm leading-relaxed text-white/80">
                            <span className="font-medium text-white">{claim.personaName}:</span> {claim.claim}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {status === "running" && (
            <form onSubmit={handleDirectiveSubmit} className="mx-auto flex w-full max-w-3xl items-center gap-2">
              <select
                value={calledOnId}
                onChange={(e) => setCalledOnId(e.target.value)}
                disabled={listenMode !== "idle"}
                className="rounded-xl border border-line bg-surface px-3 py-2.5 text-xs text-white outline-none transition-colors focus:border-accent disabled:opacity-50"
              >
                <option value="">Everyone</option>
                {roster.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                value={directiveText}
                onChange={(e) => setDirectiveText(e.target.value)}
                placeholder={
                  listenMode === "listening"
                    ? "Listening…"
                    : calledOnId
                      ? `Say something to ${roster.find((p) => p.id === calledOnId)?.name}…`
                      : "Chime in with the panel…"
                }
                disabled={listenMode !== "idle"}
                required
                className="flex-1 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-white placeholder-muted-2 outline-none transition-colors focus:border-accent disabled:opacity-50"
              />
              {canSpeak && (
                <button
                  type="button"
                  onClick={() => (listenMode === "idle" ? startListening("directive") : abortListening())}
                  className={`rounded-full px-3 py-2.5 text-sm font-semibold transition-colors ${
                    listenMode === "listening"
                      ? "bg-danger text-surface hover:bg-danger-2"
                      : "bg-tile text-white hover:bg-tile-hover"
                  }`}
                  title={listenMode === "listening" ? "Stop listening" : "Speak instead of typing"}
                >
                  {listenMode === "listening" ? "⏹" : "🎤"}
                </button>
              )}
              <button type="submit" disabled={directiveSubmitting || listenMode !== "idle"} className={btnClass(true)}>
                {directiveSubmitting ? "Sending…" : "Send"}
              </button>
            </form>
          )}
          {directiveError && <p className="mx-auto -mt-2 w-full max-w-3xl text-xs text-danger">{directiveError}</p>}

          {status === "paused_for_user" && pendingQuestion && (
            <div className="mx-auto w-full max-w-3xl rounded-2xl border border-accent/50 bg-surface-2 p-5 shadow-lg">
              <p className="mb-3 text-sm">
                <span className="font-semibold text-accent">{lastAsking?.personaName ?? "A panelist"} asks:</span>{" "}
                <span className="text-muted">{pendingQuestion}</span>
              </p>
              <form onSubmit={handleAnswerSubmit}>
                <textarea
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  rows={3}
                  required
                  disabled={listenMode !== "idle"}
                  placeholder={listenMode === "listening" ? "Listening… speak your answer" : "Type your answer…"}
                  className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-white placeholder-muted-2 outline-none transition-colors focus:border-accent disabled:opacity-50"
                />
                {error && <p className="mt-2 text-xs text-danger">{error}</p>}
                <div className="mt-3 flex items-center justify-end gap-2">
                  {canSpeak && (
                    <button
                      type="button"
                      onClick={() => (listenMode === "idle" ? startListening("answer") : abortListening())}
                      className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                        listenMode === "listening"
                          ? "bg-danger text-surface hover:bg-danger-2"
                          : "bg-tile text-white hover:bg-tile-hover"
                      }`}
                      title={listenMode === "listening" ? "Stop listening" : "Speak your answer"}
                    >
                      {listenMode === "listening" ? "⏹ Stop" : "🎤 Speak answer"}
                    </button>
                  )}
                  <button type="submit" disabled={submitting || listenMode !== "idle"} className={btnClass(true)}>
                    {submitting ? "Sending…" : "Send answer"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {status === "complete" && (
            <p className="text-center text-sm text-muted">
              Debate complete.{" "}
              <a href={`/sessions/${sessionId}/report`} className="font-medium text-accent hover:underline">
                View report →
              </a>
            </p>
          )}
        </div>

        {panelOpen && (
          <div className="flex w-80 shrink-0 flex-col border-l border-line bg-surface-2/30">
            <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
              <span className="text-sm font-medium">Transcript</span>
              <span className="text-xs text-muted">{transcript.length} turns</span>
            </div>
            <div ref={panelBodyRef} className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-4 py-3">
              {transcript.map((entry, i) =>
                entry.type === "user_answer" ? (
                  <div key={i} className="ml-auto max-w-[92%] rounded-2xl rounded-tr-sm bg-tile px-3.5 py-2.5 text-xs leading-relaxed">
                    {entry.answer}
                  </div>
                ) : entry.type === "user_message" ? (
                  <div key={i} className="ml-auto max-w-[92%] rounded-2xl rounded-tr-sm bg-tile px-3.5 py-2.5 text-xs leading-relaxed">
                    <span className="font-semibold text-accent">
                      You{entry.addressedPersonaName ? ` → ${entry.addressedPersonaName}` : ""}:
                    </span>{" "}
                    {entry.text}
                  </div>
                ) : (
                  <div key={i} className="rounded-2xl rounded-tl-sm border border-line bg-surface p-3.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-accent">
                      <span className={`inline-block h-2 w-2 rounded-full ${avatarColorClass(entry.personaId)}`} />
                      {entry.personaName}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed">{entry.turn.message}</p>
                    <p className="mt-2 border-l-2 border-line pl-2.5 text-[11px] text-muted italic">
                      Concern: {entry.turn.concern}
                    </p>
                  </div>
                ),
              )}
            </div>
          </div>
        )}
      </div>

      <footer className="flex items-center justify-between gap-3 border-t border-line bg-surface-2/50 px-4 py-3 backdrop-blur sm:justify-center">
        <button className={btnClass(speechEnabled)} onClick={() => setSpeechEnabled((v) => !v)}>
          {speechEnabled ? "🔊 Speaking" : "🔇 Muted"}
        </button>
        <button className={btnClass(panelOpen)} onClick={() => setPanelOpen((v) => !v)}>
          💬 Transcript
        </button>
        <a href="/dashboard" className="rounded-full bg-danger px-4 py-2 text-xs font-semibold text-surface shadow-lg shadow-danger/15 transition-colors hover:bg-danger-2">
          Leave
        </a>
      </footer>
    </div>
  );
}
