"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LIVE_MODEL } from "@/lib/gemini-models";
import { ASSISTANT_LANGUAGE_AND_IDENTITY } from "@/lib/assistant-instructions";
import type { Mode } from "@/lib/client/types";

const MODE_LABELS: Record<Mode, string> = {
  truth: "Truth Scanner",
  price: "Live Price",
  awareness: "Situational",
  ask: "General",
  build: "Project Builder",
};

type SpeechRecognitionResultLike = { transcript: string };
type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<SpeechRecognitionResultLike>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

type HookOptions = {
  mode: Mode;
  context: string;
  speakerOn: boolean;
  captureFrame: () => string | null;
  onDraft: (value: string) => void;
  onAnalysis: (title: string, text: string) => void;
  onLog: (role: "user" | "assistant", text: string) => void;
  onSpeak: (text: string) => void;
  onNotice: (message: string) => void;
};

async function readJson<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) throw new Error(`API returned a non-JSON response (HTTP ${response.status}).`);
  return response.json() as Promise<T>;
}

export function useSmartAiLive({ mode, context, speakerOn, captureFrame, onDraft, onAnalysis, onLog, onSpeak, onNotice }: HookOptions) {
  const socketRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const liveTimeoutRef = useRef<number | null>(null);
  const mutedRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [live, setLive] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [transcript, setTranscript] = useState("Ask a question, check a price, or start planning a project.");
  const [status, setStatus] = useState("Ready");
  const [busy, setBusy] = useState(false);

  useEffect(() => { mutedRef.current = muted; }, [muted]);

  const stop = useCallback(() => {
    setConnecting(false);
    if (liveTimeoutRef.current !== null) window.clearTimeout(liveTimeoutRef.current);
    liveTimeoutRef.current = null;
    processorRef.current?.disconnect();
    processorRef.current = null;
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Session stopped");
    if (audioContextRef.current && audioContextRef.current.state !== "closed") void audioContextRef.current.close();
    audioContextRef.current = null;
    setLive(false);
    setStatus("Session stopped");
  }, []);

  useEffect(() => () => {
    recognitionRef.current?.stop();
    if (liveTimeoutRef.current !== null) window.clearTimeout(liveTimeoutRef.current);
    processorRef.current?.disconnect();
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (socketRef.current && socketRef.current.readyState < WebSocket.CLOSING) socketRef.current.close();
    if (audioContextRef.current && audioContextRef.current.state !== "closed") void audioContextRef.current.close();
  }, []);

  const speak = useCallback((text: string) => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utterance);
  }, []);

  const sendPrompt = useCallback(async (prompt: string) => {
    const text = prompt.trim();
    if (!text || busy) return false;
    const socket = socketRef.current;
    if (live && socket?.readyState === WebSocket.OPEN) {
      setTranscript((current) => `${current ? `${current}\n\n` : ""}You: ${text}`);
      onLog("user", text);
      try {
        socket.send(JSON.stringify({ realtimeInput: { text } }));
        return true;
      } catch {
        onNotice("Live session could not send that prompt. Use text fallback or reconnect.");
      }
    }

    setBusy(true);
    setStatus("Thinking…");
    setTranscript((current) => `${current ? `${current}\n\n` : ""}You: ${text}`);
    onLog("user", text);
    try {
      const response = await fetch("/api/assist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode, image: captureFrame(), context, prompt: text }),
      });
      const payload = await readJson<{ text?: string; error?: string }>(response);
      if (!response.ok) throw new Error(payload.error ?? "Assistant could not complete the request.");
      const answer = payload.text?.trim();
      if (!answer) throw new Error("Assistant returned an empty response.");
      setTranscript((current) => `${current ? `${current}\n\n` : ""}Smart AI: ${answer}`);
      onAnalysis(MODE_LABELS[mode], answer);
      onLog("assistant", answer);
      onSpeak(answer);
      setStatus("Ready");
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Assistant request failed.";
      onNotice(message);
      setTranscript((current) => `${current ? `${current}\n\n` : ""}Smart AI: ${message}`);
      setStatus("Assistant unavailable");
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, captureFrame, context, live, mode, onAnalysis, onLog, onNotice, onSpeak]);

  const toggleSpeechRecognition = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setListening(false);
      return;
    }
    const SpeechRecognition = (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      onNotice("Speech-to-text is not supported by this browser. You can type or paste a prompt instead.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "hi-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const value = Array.from(event.results).map((result) => result[0]?.transcript ?? "").join("").trim();
      if (value) onDraft(value);
    };
    recognition.onerror = (event) => {
      setListening(false);
      recognitionRef.current = null;
      onNotice(event.error === "not-allowed"
        ? "Microphone permission was denied. Allow microphone access in browser settings."
        : "Speech recognition stopped. You can still type or paste a prompt.");
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    try {
      recognition.start();
      recognitionRef.current = recognition;
      setListening(true);
    } catch {
      onNotice("Speech recognition could not start. Check microphone permissions.");
    }
  }, [onDraft, onNotice]);

  const fallbackToText = useCallback((reason: string, quiet = false) => {
    stop();
    if (socketRef.current) {
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket.readyState < WebSocket.CLOSING) socket.close();
    }
    setConnecting(false);
    setLive(false);
    setStatus("Text assistant ready");
    setTranscript((current) => current === "Connecting to Gemini Live…" ? "लाइव आवाज़ उपलब्ध नहीं है। आप लिखकर या बोलकर प्रश्न पूछ सकते हैं।" : current);
    if (!quiet) onNotice(`${reason} लिखकर या बोलकर प्रश्न पूछना जारी रखें।`);
  }, [onNotice, stop]);

  const startLive = useCallback(async () => {
    if (live || connecting) {
      if (live) stop();
      return;
    }
    setConnecting(true);
    setStatus("Starting voice session…");
    setTranscript("Connecting to Gemini Live…");
    try {
      const tokenResponse = await fetch("/api/live-token", { method: "POST" });
      let tokenPayload: { token?: string; error?: string };
      try {
        tokenPayload = await readJson(tokenResponse);
      } catch {
        fallbackToText(`Live endpoint is unavailable (HTTP ${tokenResponse.status}).`, true);
        return;
      }
      if (!tokenResponse.ok || !tokenPayload.token) {
        fallbackToText(tokenResponse.status === 404
          ? "Live voice is unavailable (HTTP 404)."
          : tokenPayload.error ?? `Live voice is unavailable (HTTP ${tokenResponse.status}).`, true);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        fallbackToText("Microphone access is not available in this browser.");
        return;
      }
      let mic: MediaStream;
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      } catch {
        fallbackToText("Microphone permission was denied or unavailable.");
        return;
      }
      micStreamRef.current = mic;

      const socket = new WebSocket(
        `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?access_token=${encodeURIComponent(tokenPayload.token)}`,
      );
      socketRef.current = socket;
      let setupComplete = false;
      let fallbackStarted = false;
      const fallback = (reason: string) => {
        if (fallbackStarted || setupComplete) return;
        fallbackStarted = true;
        stop();
        fallbackToText(reason, true);
      };
      liveTimeoutRef.current = window.setTimeout(() => fallback("Gemini Live did not finish connecting."), 15_000);
      socket.onopen = () => {
        try {
          socket.send(JSON.stringify({
            setup: {
              model: LIVE_MODEL,
              generationConfig: { responseModalities: ["AUDIO"] },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              speechConfig: { languageCode: "hi-IN" },
              systemInstruction: {
                parts: [{ text: `${ASSISTANT_LANGUAGE_AND_IDENTITY}\n\n${MODE_LABELS[mode]} में संक्षिप्त और उपयोगी सहायता दो। उपयोगकर्ता का संदर्भ: ${context.trim() || "कोई अतिरिक्त संदर्भ नहीं।"} लोगों की पहचान न करो और देखी गई बातों को अनिश्चित अनुमान से अलग रखो।` }],
              },
            },
          }));
        } catch {
          fallback("Gemini Live setup failed.");
        }
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as {
            serverContent?: {
              modelTurn?: { parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string } }> };
              inputTranscription?: { text?: string };
              outputTranscription?: { text?: string };
            };
            setupComplete?: unknown;
            error?: { message?: string; status?: string };
          };
          if (message.error) {
            const detail = message.error.message ?? "Gemini Live rejected the session.";
            if (!setupComplete) fallback(`${detail}${message.error.status ? ` (${message.error.status})` : ""}`);
            else {
              onNotice(`${detail}${message.error.status ? ` (${message.error.status})` : ""}`);
              stop();
            }
            return;
          }
          if (message.setupComplete) {
            setupComplete = true;
            setConnecting(false);
            if (liveTimeoutRef.current !== null) window.clearTimeout(liveTimeoutRef.current);
            liveTimeoutRef.current = null;
            setLive(true);
            setStatus("Live session active");
          }
          const parts = message.serverContent?.modelTurn?.parts ?? [];
          const text = parts.map((part) => part.text ?? "").join("").trim()
            || message.serverContent?.outputTranscription?.text?.trim() || "";
          const userText = message.serverContent?.inputTranscription?.text?.trim();
          if (userText) {
            setTranscript((current) => `${current ? `${current}\n\n` : ""}You: ${userText}`);
            onLog("user", userText);
          }
          if (text) {
            setTranscript((current) => `${current ? `${current}\n\n` : ""}Smart AI: ${text}`);
            onAnalysis(MODE_LABELS[mode], text);
            onLog("assistant", text);
          }
          for (const part of parts) {
            if (speakerOn && part.inlineData?.mimeType?.startsWith("audio/") && part.inlineData.data) {
              const audio = audioContextRef.current ?? new AudioContext();
              audioContextRef.current = audio;
              if (audio.state === "suspended") void audio.resume();
              const bytes = Uint8Array.from(atob(part.inlineData.data), (char) => char.charCodeAt(0));
              const samples = new Int16Array(bytes.buffer);
              const buffer = audio.createBuffer(1, samples.length, 24000);
              const channel = buffer.getChannelData(0);
              for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;
              const source = audio.createBufferSource();
              source.buffer = buffer;
              source.connect(audio.destination);
              source.start();
            }
          }
        } catch {
          onNotice("A Live response could not be read. Text prompts remain available.");
        }
      };
      socket.onerror = () => {
        if (!setupComplete) fallback("Gemini Live could not connect.");
      };
      socket.onclose = (event) => {
        if (!setupComplete && event.code !== 1000) fallback(`Gemini Live disconnected before starting (code ${event.code}).`);
        else if (setupComplete) {
          setLive(false);
          setConnecting(false);
          setStatus("Live session stopped");
        }
      };

      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;
      const micSource = audioContext.createMediaStreamSource(mic);
      const processor = audioContext.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = (audioEvent) => {
        if (mutedRef.current || !setupComplete || socket.readyState !== WebSocket.OPEN) return;
        const input = audioEvent.inputBuffer.getChannelData(0);
        const pcm = new Int16Array(input.length);
        for (let i = 0; i < input.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, input[i] * 32767));
        const bytes = new Uint8Array(pcm.buffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        socket.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: btoa(binary) }] } }));
      };
      micSource.connect(processor);
      processor.connect(audioContext.destination);
    } catch (error) {
      stop();
      fallbackToText(error instanceof Error ? error.message : "Gemini Live could not start.", true);
    }
  }, [connecting, context, fallbackToText, live, mode, onAnalysis, onLog, onNotice, speakerOn, stop]);

  const interrupt = useCallback(() => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ realtimeInput: { text: "Interrupt the current response and wait." } }));
      setStatus("Interrupted");
    }
  }, []);

  const toggleMute = useCallback(() => setMuted((current) => !current), []);

  useEffect(() => {
    if (!live || !captureFrame) return;
    const timer = window.setInterval(() => {
      const socket = socketRef.current;
      const frame = captureFrame();
      if (frame && socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: "image/jpeg", data: frame.split(",")[1] }] } }));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [captureFrame, live]);

  return {
    live, connecting, listening, muted, transcript, status, busy, setTranscript, setStatus, setMuted, toggleMute,
    startLive, stop, sendPrompt, toggleSpeechRecognition, interrupt, speak,
  };
}
