"use client";

import {
  AudioLines, BadgeCheck, Camera, ChevronDown, CircleStop, Crown, History,
  LockKeyhole, Mic, MicOff, MonitorUp, RotateCcw, Search, Send, Settings,
  ShieldAlert, ShoppingBag, Sparkles, Square, UnlockKeyhole, Volume2, VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LIVE_MODEL } from "@/lib/gemini-models";

type Mode = "truth" | "price" | "awareness" | "ask";
type Source = "camera" | "screen";
type MemoryItem = {
  id: string;
  title: string;
  mode: string;
  summary: string;
  tag?: string | null;
  price?: string | null;
  created_at: string;
};
type SessionLog = { role: "user" | "assistant"; content: string; mode: string; created_at: string };
type SessionPreferences = {
  mode: Mode;
  source: Source;
  camera: "environment" | "user";
  muted: boolean;
  speakerOn: boolean;
  context: string;
  voicePhrase: string;
};

const modeLabels: Record<Mode, string> = {
  truth: "Truth Scanner",
  price: "Live Price",
  awareness: "Situational",
  ask: "General",
};

const demoMemories: MemoryItem[] = [
  {
    id: "demo-1",
    title: "Freshness check",
    mode: "truth",
    summary: "Demo memory: A freshness scan is saved here when an image is analyzed.",
    tag: "produce",
    created_at: new Date().toISOString(),
  },
];

async function readApiPayload<T>(response: Response, endpoint: string): Promise<T> {
  const text = await response.text();
  if (!text.trim()) {
    throw new Error(`${endpoint} returned an empty response (HTTP ${response.status}). Verify that the deployment is serving its API routes.`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    if (response.status === 404) {
      throw new Error(`${endpoint} was not found (HTTP 404). Check the deployed API routes; this is not a Gemini API-key configuration error.`);
    }
    throw new Error(`${endpoint} returned a non-JSON response (HTTP ${response.status}). Check the deployed API route and try again.`);
  }
}

export default function SmartAIPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const frameTimerRef = useRef<number | null>(null);
  const micTrackRef = useRef<MediaStreamTrack | null>(null);
  const liveTimeoutRef = useRef<number | null>(null);

  const [source, setSource] = useState<Source>("camera");
  const [camera, setCamera] = useState<"environment" | "user">("environment");
  const [mode, setMode] = useState<Mode>("ask");
  const [live, setLive] = useState(false);
  const [liveConnecting, setLiveConnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [status, setStatus] = useState("Ready");
  const [transcript, setTranscript] = useState("Ask about anything in the camera or shared screen.");
  const [context, setContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memoryConfigured, setMemoryConfigured] = useState(false);
  const [voiceLocked, setVoiceLocked] = useState(false);
  const [voicePhrase, setVoicePhrase] = useState("unlock smart ai");
  const [commandStatus, setCommandStatus] = useState("Unlocked");
  const [analysis, setAnalysis] = useState<{ title: string; text: string } | null>(null);
  const [installEvent, setInstallEvent] = useState<Event | null>(null);
  const [notice, setNotice] = useState("");
  const [prompt, setPrompt] = useState("");
  const [promptBusy, setPromptBusy] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionStorageMode, setSessionStorageMode] = useState<"loading" | "cloud" | "local" | "error">("loading");
  const mutedRef = useRef(muted);
  const speakerOnRef = useRef(speakerOn);

  const applyPreferences = useCallback((preferences: SessionPreferences) => {
    if (["truth", "price", "awareness", "ask"].includes(preferences.mode)) setMode(preferences.mode);
    if (["camera", "screen"].includes(preferences.source)) setSource(preferences.source);
    if (preferences.camera === "environment" || preferences.camera === "user") setCamera(preferences.camera);
    if (typeof preferences.muted === "boolean") setMuted(preferences.muted);
    if (typeof preferences.speakerOn === "boolean") setSpeakerOn(preferences.speakerOn);
    if (typeof preferences.context === "string") setContext(preferences.context);
    if (typeof preferences.voicePhrase === "string") setVoicePhrase(preferences.voicePhrase);
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  useEffect(() => {
    void loadMemory();
  }, []);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      const savedId = localStorage.getItem("smart-ai-session-id") ?? crypto.randomUUID();
      localStorage.setItem("smart-ai-session-id", savedId);
      if (active) setSessionId(savedId);
      try {
        const response = await fetch(`/api/session?sessionId=${encodeURIComponent(savedId)}`, { cache: "no-store" });
        const payload = await readApiPayload<{
          configured?: boolean;
          logs?: SessionLog[];
          settings?: SessionPreferences | null;
          error?: string;
        }>(response, "Session API");
        if (!response.ok) throw new Error(payload.error ?? "Saved session could not be loaded.");
        if (payload.configured) {
          if (payload.settings) applyPreferences(payload.settings);
          const logs = payload.logs ?? [];
          if (logs.length) setTranscript(logs.map((entry) => `${entry.role === "user" ? "You" : "Smart AI"}: ${entry.content}`).join("\n\n"));
          setSessionStorageMode("cloud");
        } else {
          const localSettings = localStorage.getItem("smart-ai-session-settings");
          if (localSettings) applyPreferences(JSON.parse(localSettings) as SessionPreferences);
          const localLogs = localStorage.getItem("smart-ai-session-logs");
          const logs = localLogs ? JSON.parse(localLogs) as SessionLog[] : [];
          if (logs.length) setTranscript(logs.map((entry) => `${entry.role === "user" ? "You" : "Smart AI"}: ${entry.content}`).join("\n\n"));
          setSessionStorageMode("local");
        }
        if (active) setSessionReady(true);
      } catch (error) {
        if (active) {
          setSessionStorageMode("error");
          setNotice(error instanceof Error ? error.message : "Saved session could not be loaded.");
        }
      }
    };
    void restoreSession();
    return () => { active = false; };
  }, [applyPreferences]);

  useEffect(() => {
    if (!sessionReady || !sessionId || sessionStorageMode === "error") return;
    const settings: SessionPreferences = { mode, source, camera, muted, speakerOn, context, voicePhrase };
    if (sessionStorageMode === "local") {
      localStorage.setItem("smart-ai-session-settings", JSON.stringify(settings));
      return;
    }
    void fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "settings", sessionId, settings }),
    }).then(async (response) => {
      if (!response.ok) {
        const payload = await readApiPayload<{ error?: string }>(response, "Session API");
        throw new Error(payload.error ?? "Session settings could not be saved.");
      }
    }).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Session settings could not be saved."));
  }, [sessionId, sessionReady, sessionStorageMode, mode, source, camera, muted, speakerOn, context, voicePhrase]);

  useEffect(() => {
    mutedRef.current = muted;
    if (micTrackRef.current) micTrackRef.current.enabled = !muted;
  }, [muted]);

  useEffect(() => {
    speakerOnRef.current = speakerOn;
  }, [speakerOn]);

  const saveSessionLog = useCallback(async (role: SessionLog["role"], content: string) => {
    if (!content.trim() || !sessionId) return;
    const item: SessionLog = { role, content: content.trim().slice(0, 4000), mode, created_at: new Date().toISOString() };
    if (sessionStorageMode === "local") {
      try {
        const previous = JSON.parse(localStorage.getItem("smart-ai-session-logs") ?? "[]") as SessionLog[];
        localStorage.setItem("smart-ai-session-logs", JSON.stringify([...previous, item].slice(-100)));
      } catch {
        setNotice("Local session history could not be saved.");
      }
      return;
    }
    if (sessionStorageMode !== "cloud") return;
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "log", sessionId, role, content: item.content, mode }),
      });
      if (!response.ok) {
        const payload = await readApiPayload<{ error?: string }>(response, "Session API");
        throw new Error(payload.error ?? "Session history could not be saved.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Session history could not be saved.");
    }
  }, [mode, sessionId, sessionStorageMode]);

  useEffect(() => {
    if (voiceLocked && "webkitSpeechRecognition" in window) {
      const SpeechRecognition = (window as unknown as {
        webkitSpeechRecognition: new () => {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          start: () => void;
          stop: () => void;
          onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: (event: { error?: string }) => void;
        };
      }).webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = "en-US";
      recognition.onresult = (event) => {
        const last = event.results[event.results.length - 1];
        const phrase = last[0]?.transcript?.trim().toLowerCase();
        if (phrase?.includes(voicePhrase.trim().toLowerCase())) {
          setVoiceLocked(false);
          setCommandStatus("Unlocked by voice");
        }
      };
      recognition.onerror = (event) => {
        setCommandStatus("Voice unlock unavailable");
        setNotice(event.error === "not-allowed"
          ? "Allow microphone access for voice unlock, or unlock manually."
          : "Voice recognition stopped. You can still unlock manually.");
      };
      try {
        recognition.start();
      } catch {
        setCommandStatus("Voice unlock unavailable");
        setNotice("Voice recognition could not start. You can unlock manually.");
      }
      return () => recognition.stop();
    } else if (voiceLocked) {
      setCommandStatus("Voice unlock unsupported");
      setNotice("This browser does not support voice unlock. Unlock manually to continue.");
    }
  }, [voiceLocked, voicePhrase]);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const attachStream = useCallback((stream: MediaStream) => {
    stopTracks();
    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.muted = true;
      void videoRef.current.play().catch(() => undefined);
    }
  }, [stopTracks]);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice("Camera access is unavailable in this browser.");
      return;
    }
    setStatus("Requesting camera...");
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: camera }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotAllowedError") throw error;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: camera }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch (fallbackError) {
          if (fallbackError instanceof DOMException && fallbackError.name === "NotAllowedError") throw fallbackError;
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
      }
      attachStream(stream);
      setStatus("Camera ready");
      setNotice("");
    } catch (error) {
      setNotice(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in browser settings."
        : "No available camera could be started.");
      setStatus("Camera unavailable");
    }
  }, [attachStream, camera]);

  useEffect(() => {
    if (source === "camera") void startCamera();
    if (source !== "camera") stopTracks();
  }, [source, camera, startCamera, stopTracks]);

  const startScreen = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice("Screen sharing is not supported on this browser or device. Use a browser on HTTPS.");
      setStatus("Screen share unavailable");
      return;
    }
    setStatus("Choose a screen...");
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 10, max: 15 } },
        audio: false,
      });
      attachStream(stream);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        stopTracks();
        setStatus("Screen sharing stopped");
        setNotice("Screen sharing ended.");
      }, { once: true });
      setStatus("Screen sharing");
      setNotice("");
    } catch (error) {
      setNotice(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Screen sharing was cancelled or blocked."
        : "Screen sharing could not be started.");
      setStatus("Screen unavailable");
    }
  };

  const captureFrame = useCallback((): string | null => {
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    const canvas = document.createElement("canvas");
    const width = Math.min(video.videoWidth || 1280, 1280);
    const height = Math.min(video.videoHeight || 720, 720);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.72);
  }, []);

  const playPcm16 = useCallback(async (base64: string) => {
    if (!speakerOnRef.current) return;
    const context = audioContextRef.current ?? new AudioContext();
    audioContextRef.current = context;
    if (context.state === "suspended") await context.resume();
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const samples = new Int16Array(bytes.buffer);
    const audioBuffer = context.createBuffer(1, samples.length, 24000);
    const channel = audioBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;
    const sourceNode = context.createBufferSource();
    sourceNode.buffer = audioBuffer;
    sourceNode.connect(context.destination);
    sourceNode.start();
  }, []);

  const stopLive = useCallback(() => {
    setLiveConnecting(false);
    if (frameTimerRef.current !== null) {
      window.clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    if (liveTimeoutRef.current !== null) {
      window.clearTimeout(liveTimeoutRef.current);
      liveTimeoutRef.current = null;
    }
    processorRef.current?.disconnect();
    processorRef.current = null;
    micTrackRef.current?.stop();
    micTrackRef.current = null;
    socketRef.current?.close();
    socketRef.current = null;
    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      void audioContextRef.current.close();
    }
    audioContextRef.current = null;
    setLive(false);
    setStatus("Session stopped");
  }, []);

  const startLive = async () => {
    if (live) {
      stopLive();
      return;
    }
    if (liveConnecting) return;
    setLiveConnecting(true);
    setStatus("Starting Smart AI...");
    setTranscript("Connecting to Gemini Live...");
    try {
      if (!streamRef.current && source === "camera") await startCamera();
      if (!streamRef.current) throw new Error("Start the camera or share your screen before speaking.");
      const tokenResponse = await fetch("/api/live-token", { method: "POST" });
      const tokenPayload = await readApiPayload<{ token?: string; error?: string }>(tokenResponse, "Gemini Live API");
      const serverHasGeminiKey = tokenResponse.status !== 503;
      if (!tokenResponse.ok || !tokenPayload.token) throw new Error(tokenPayload.error ?? "Gemini Live is not configured.");

      const mic = await navigator.mediaDevices?.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      if (!mic) throw new Error("Microphone access is unavailable.");
      micTrackRef.current = mic.getAudioTracks()[0] ?? null;

      const socket = new WebSocket(
        `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?access_token=${encodeURIComponent(tokenPayload.token)}`,
      );
      let setupComplete = false;
      socketRef.current = socket;
      liveTimeoutRef.current = window.setTimeout(() => {
        if (!setupComplete) {
          setNotice("Gemini Live did not finish connecting. Check Live API access and try again.");
          socket.close();
        }
      }, 15_000);
      socket.onopen = () => {
        try {
          socket.send(JSON.stringify({
            setup: {
              model: LIVE_MODEL,
              generationConfig: { responseModalities: ["AUDIO"] },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: {
                parts: [{ text: "You are Smart AI. Give concise, accessible, privacy-preserving assistance. Do not identify people. Distinguish observations from uncertainty." }],
              },
            },
          }));
        } catch (error) {
          setNotice(error instanceof Error ? `Gemini Live setup failed: ${error.message}` : "Gemini Live setup failed.");
          setStatus("Live session failed");
          socket.close();
        }
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as {
            serverContent?: {
              modelTurn?: { parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string } }> };
              inputTranscription?: { text?: string };
              outputTranscription?: { text?: string };
              turnComplete?: boolean;
            };
            setupComplete?: unknown;
            error?: { message?: string; status?: string };
          };
          if (message.error) {
            const detail = message.error.message ?? "Gemini rejected the Live session.";
            setNotice(message.error.status ? `${detail} (${message.error.status})` : detail);
            setStatus("Live session failed");
            socket.close();
            return;
          }
          if (message.setupComplete) {
            setupComplete = true;
            setLiveConnecting(false);
            if (liveTimeoutRef.current !== null) {
              window.clearTimeout(liveTimeoutRef.current);
              liveTimeoutRef.current = null;
            }
            setLive(true);
            setStatus("Live session active");
          }
          const parts = message.serverContent?.modelTurn?.parts ?? [];
          const text = parts.map((part) => part.text ?? "").join("").trim()
            || message.serverContent?.outputTranscription?.text?.trim()
            || "";
          const userText = message.serverContent?.inputTranscription?.text?.trim();
          if (userText) {
            setTranscript((current) => `${current ? `${current}\n\n` : ""}You: ${userText}`);
            void saveSessionLog("user", userText);
          }
          if (text) {
            setTranscript((current) => `${current ? `${current}\n\n` : ""}Smart AI: ${text}`);
            void saveSessionLog("assistant", text);
          }
          for (const part of parts) {
            if (part.inlineData?.mimeType?.startsWith("audio/") && part.inlineData.data) void playPcm16(part.inlineData.data);
          }
        } catch (error) {
          setNotice(error instanceof Error ? `Live response could not be read: ${error.message}` : "Live response could not be read.");
        }
      };
      socket.onerror = () => {
        setNotice(serverHasGeminiKey
          ? "Gemini Live connection failed. The server has GEMINI_API_KEY configured; check Live API access, model availability, and network."
          : "Gemini Live is unavailable because GEMINI_API_KEY is not configured on the server. Add it to the production environment and redeploy.");
        setStatus("Live connection error");
      };
      socket.onclose = (event) => {
        setLiveConnecting(false);
        if (socketRef.current === socket) stopLive();
        if (event.code !== 1000) {
          const phase = setupComplete ? "during the session" : "before the session started";
          const diagnostic = serverHasGeminiKey
            ? "The server has GEMINI_API_KEY configured; check Live API access, model availability, and network."
            : "GEMINI_API_KEY is not configured on the server; add it to the production environment and redeploy.";
          setNotice(`Gemini Live disconnected ${phase} (code ${event.code}${event.reason ? `: ${event.reason}` : ""}). ${diagnostic}`);
          setStatus("Live session failed");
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
        socket.send(JSON.stringify({
          realtimeInput: { mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: btoa(binary) }] },
        }));
      };
      micSource.connect(processor);
      processor.connect(audioContext.destination);

      frameTimerRef.current = window.setInterval(() => {
        if (!setupComplete || socket.readyState !== WebSocket.OPEN) return;
        const frame = captureFrame();
        if (frame) {
          const data = frame.split(",")[1];
          socket.send(JSON.stringify({
            realtimeInput: { mediaChunks: [{ mimeType: "image/jpeg", data }] },
          }));
        }
      }, 1000);
    } catch (error) {
      setLiveConnecting(false);
      stopLive();
      setNotice(error instanceof Error ? error.message : "Could not start the live session.");
      setTranscript("Session unavailable.");
      setStatus("Not connected");
    }
  };

  const interrupt = () => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ realtimeInput: { text: "Interrupt the current response and wait." } }));
      setStatus("Interrupted");
    }
  };

  const analyze = async (promptText = "") => {
    if (voiceLocked) {
      setNotice("Sensitive actions are locked. Say or enter your voice command.");
      return false;
    }
    setBusy(true);
    setNotice("");
    setStatus("Analyzing...");
    try {
      const image = captureFrame();
      if (!image) throw new Error("The live preview is not ready yet. Wait for the camera or shared screen to appear, then try again.");
      const response = await fetch("/api/assist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode, image, context, prompt: promptText }),
      });
      const payload = await readApiPayload<{ text?: string; error?: string }>(response, "Assistant API");
      if (!response.ok) throw new Error(payload.error ?? "Analysis could not be completed.");
      setAnalysis({
        title: modeLabels[mode],
        text: payload.text ?? "",
      });
      setTranscript((current) => `${current ? `${current}\n\n` : ""}Smart AI: ${payload.text ?? ""}`);
      void saveSessionLog("assistant", payload.text ?? "");
      setStatus("Analysis complete");
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Analysis failed.");
      setStatus("Analysis unavailable");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const sendPrompt = async () => {
    const text = prompt.trim();
    if (!text) return;
    if (voiceLocked) {
      setNotice("Sensitive actions are locked. Say or enter your voice command.");
      return;
    }
    if (live) {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        setNotice("The Live session is reconnecting. Wait until it is connected, or stop it to send a scanner request.");
        return;
      }
      setTranscript((current) => `${current ? `${current}\n\n` : ""}You: ${text}`);
      void saveSessionLog("user", text);
      try {
        socket.send(JSON.stringify({ realtimeInput: { text } }));
        setPrompt("");
      } catch {
        setNotice("The Live session could not send your prompt. Reconnect and try again.");
      }
      return;
    }
    setPromptBusy(true);
    setTranscript((current) => `${current ? `${current}\n\n` : ""}You: ${text}`);
    void saveSessionLog("user", text);
    const sent = await analyze(text);
    if (sent) setPrompt("");
    setPromptBusy(false);
  };

  async function loadMemory(query = "") {
    try {
      const response = await fetch(`/api/memory${query ? `?q=${encodeURIComponent(query)}` : ""}`);
      const payload = await readApiPayload<{ configured?: boolean; items?: MemoryItem[]; error?: string }>(response, "Memory API");
      setMemoryConfigured(Boolean(payload.configured));
      if (payload.error) throw new Error(payload.error);
      if (payload.configured) setMemories(payload.items ?? []);
      else {
        const saved = localStorage.getItem("smart-ai-memory");
        setMemories(saved ? JSON.parse(saved) as MemoryItem[] : demoMemories);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Memory could not be loaded.");
    }
  }

  const saveMemory = async () => {
    const summary = analysis?.text ?? transcript;
    if (!summary || summary.startsWith("Start a live")) {
      setNotice("Analyze a scene or live response before saving.");
      return;
    }
    const item = {
      title: analysis?.title ?? `${modeLabels[mode]} memory`,
      mode,
      summary,
      tag: context.trim().slice(0, 120) || null,
      price: mode === "price" ? context.trim().slice(0, 120) : null,
    };
    if (!memoryConfigured) {
      const next = [{
        id: crypto.randomUUID(),
        ...item,
        created_at: new Date().toISOString(),
      }, ...memories.filter((entry) => entry.id !== "demo-1")];
      setMemories(next);
      localStorage.setItem("smart-ai-memory", JSON.stringify(next));
      setNotice("Saved to this device. Add Supabase to enable cloud memory.");
      return;
    }
    try {
      const response = await fetch("/api/memory", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(item),
      });
      if (!response.ok) {
        const payload = await readApiPayload<{ error?: string }>(response, "Memory API");
        throw new Error(payload.error ?? "Memory could not be saved.");
      }
      await loadMemory(memoryQuery);
      setNotice("Saved to Supabase memory.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Memory could not be saved.");
    }
  };

  const installPwa = async () => {
    if (!installEvent) {
      setNotice("Use the browser menu and choose Install app or Add to Home Screen.");
      return;
    }
    const prompt = installEvent as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
    await prompt.prompt();
    await prompt.userChoice;
    setInstallEvent(null);
  };

  const toggleLock = () => {
    if (!voiceLocked) {
      setVoiceLocked(true);
      setCommandStatus("Locked");
    } else {
      setVoiceLocked(false);
      setCommandStatus("Unlocked manually");
    }
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark"><Sparkles size={18} /></span><span>Smart AI</span></div>
        <div className="top-actions">
          <span className={`live-pill ${live ? "active" : ""}`}><span className={live ? "record-dot" : "idle-dot"} />{live ? "LIVE" : status}</span>
          <button className="icon-button" aria-label="Install Smart AI" onClick={installPwa}><Settings size={19} /></button>
        </div>
      </header>

      <section className="workspace">
        <div className="source-tabs" role="tablist" aria-label="Visual source">
          <button className={source === "camera" ? "active" : ""} role="tab" aria-selected={source === "camera"} onClick={() => {
            if (source !== "camera") setSource("camera");
            else if (!streamRef.current) void startCamera();
          }}><Camera size={17} />Camera</button>
          <button className={source === "screen" ? "active" : ""} role="tab" aria-selected={source === "screen"} onClick={() => {
            setSource("screen");
            void startScreen();
          }}><MonitorUp size={17} />Screen</button>
        </div>

        <div className={`vision-card ${source === "screen" ? "screen-preview" : ""}`}>
          <video ref={videoRef} playsInline autoPlay muted />
          {!streamRef.current && (
            <div className="empty-vision">
              {source === "camera" ? <Camera size={34} /> : <MonitorUp size={34} />}
              <strong>{source === "camera" ? "Camera preview" : "Share your screen"}</strong>
              <span>{source === "camera" ? "Allow camera access to get started" : "Choose a window or screen to share"}</span>
            </div>
          )}
          <div className="scan-grid" aria-hidden />
          <div className="vision-status"><span className={live ? "record-dot" : "idle-dot"} />{status}</div>
          {source === "camera" && (
            <button className="flip-button" onClick={() => setCamera(camera === "environment" ? "user" : "environment")} aria-label="Switch camera">
              <RotateCcw size={18} />
            </button>
          )}
        </div>

        <section className="conversation panel">
          <div className="panel-heading compact">
            <h2><AudioLines size={17} />Conversation</h2>
            <button className="text-button" onClick={() => setTranscript("")}>Clear</button>
          </div>
          <div className="transcript" aria-live="polite">{transcript}</div>
        </section>

        <div className="live-controls">
          <button className={`transport-main ${live ? "is-live" : ""}`} onClick={startLive} disabled={liveConnecting} aria-label={live ? "Stop voice conversation" : "Start voice conversation"}>
            {live ? <Square size={18} fill="currentColor" /> : <Mic size={18} />}
            {live ? "End voice" : liveConnecting ? "Connecting…" : "Start speaking"}
          </button>
          {live && <button className="transport-control" onClick={() => setMuted((value) => !value)} aria-label={muted ? "Unmute microphone" : "Mute microphone"}>{muted ? <MicOff size={19} /> : <Mic size={19} />}</button>}
          {live && <button className="transport-control" onClick={interrupt} disabled={!live} aria-label="Interrupt response"><CircleStop size={19} /></button>}
        </div>

        <details className="advanced-options">
          <summary>More options</summary>
          <label className="context-row">
            <span>Context</span>
            <input value={context} onChange={(event) => setContext(event.target.value)} placeholder="Location, item, currency, or project details" aria-label="Additional context" />
          </label>
          <div className="mode-grid" role="radiogroup" aria-label="Assistant focus">
            <button className={mode === "ask" ? "active" : ""} onClick={() => setMode("ask")} role="radio" aria-checked={mode === "ask"}><Sparkles size={19} /><span>General</span></button>
            <button className={mode === "price" ? "active" : ""} onClick={() => setMode("price")} role="radio" aria-checked={mode === "price"}><ShoppingBag size={19} /><span>Price</span></button>
            <button className={mode === "truth" ? "active" : ""} onClick={() => setMode("truth")} role="radio" aria-checked={mode === "truth"}><BadgeCheck size={19} /><span>Quality</span></button>
            <button className={mode === "awareness" ? "active" : ""} onClick={() => setMode("awareness")} role="radio" aria-checked={mode === "awareness"}><ShieldAlert size={19} /><span>Awareness</span></button>
          </div>
          <button className="analyze-button" onClick={() => void analyze()} disabled={busy}>
            {busy ? <span className="spinner" /> : <Sparkles size={18} />}{busy ? "Analyzing…" : `Analyze in ${modeLabels[mode]} mode`}
          </button>
          {analysis && (
            <section className="panel result-card">
              <div className="panel-heading compact"><h2><BadgeCheck size={17} />{analysis.title} result</h2></div>
              <p>{analysis.text}</p>
              <button className="save-button" onClick={saveMemory}><History size={16} />Save result</button>
            </section>
          )}
          <section className="panel memory-panel">
            <div className="panel-heading compact"><h2><History size={17} />Memory</h2><span className={memoryConfigured ? "memory-state cloud" : "memory-state"}>{memoryConfigured ? "Cloud" : "Local"}</span></div>
            <div className="search-row"><Search size={16} /><input value={memoryQuery} onChange={(event) => setMemoryQuery(event.target.value)} onKeyDown={(event) => event.key === "Enter" && loadMemory(memoryQuery)} placeholder="Search saved answers" aria-label="Search memory" /><button onClick={() => loadMemory(memoryQuery)} aria-label="Search"><Send size={15} /></button></div>
            <div className="memory-list">
              {memories.length === 0 ? <p className="empty-memory">No saved memories yet.</p> : memories.slice(0, 6).map((item) => (
                <button key={item.id} className="memory-item" onClick={() => setAnalysis({ title: modeLabels[item.mode as Mode] ?? "Memory", text: item.summary })}>
                  <span className="memory-icon"><Crown size={14} /></span>
                  <span><strong>{item.title}</strong><small>{new Date(item.created_at).toLocaleDateString()}</small></span><ChevronDown size={14} />
                </button>
              ))}
            </div>
            <button className="save-button subtle" onClick={saveMemory}><History size={16} />Save current answer</button>
          </section>
          <section className="panel voice-panel">
            <div className="panel-heading compact"><h2>{voiceLocked ? <LockKeyhole size={17} /> : <UnlockKeyhole size={17} />}Voice lock</h2><button className={`lock-toggle ${voiceLocked ? "locked" : ""}`} onClick={toggleLock}>{voiceLocked ? "Locked" : "Unlocked"}</button></div>
            <label><span>Unlock phrase</span><input value={voicePhrase} onChange={(event) => setVoicePhrase(event.target.value)} disabled={voiceLocked} /></label>
            <small>{commandStatus}. Sensitive actions require this unlock phrase.</small>
          </section>
          <div className="audio-options">
            <button className="transport-control" onClick={() => setSpeakerOn((value) => !value)} aria-label={speakerOn ? "Mute audio" : "Enable audio"}>{speakerOn ? <Volume2 size={19} /> : <VolumeX size={19} />}</button>
            <span>{speakerOn ? "Spoken answers on" : "Spoken answers off"}</span>
          </div>
        </details>
      </section>

      <form className="prompt-composer" onSubmit={(event) => {
        event.preventDefault();
        void sendPrompt();
      }}>
        <button type="button" className={`composer-mic ${live ? "active" : ""}`} onClick={startLive} disabled={liveConnecting} aria-label={live ? "Stop voice conversation" : "Start voice conversation"}>
          {live ? <Square size={18} fill="currentColor" /> : liveConnecting ? <span className="spinner" /> : <Mic size={19} />}
        </button>
        <input id="smart-ai-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask about what you see…" autoComplete="off" aria-label="Ask about the current view" />
        <button type="submit" disabled={!prompt.trim() || promptBusy} aria-label="Send prompt">{promptBusy ? <span className="spinner" /> : <Send size={18} />}</button>
      </form>

      {notice && <div className="notice" role="status"><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}
    </main>
  );
}
