"use client";

import {
  Activity, AudioLines, Camera, Check, ChevronDown, CircleStop, Download, History,
  Mic, MicOff, MonitorUp, RotateCcw, Search, Send, Sparkles, Square, Volume2, VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LIVE_MODEL } from "@/lib/gemini-models";

type Mode = "price" | "ask" | "build";
type Source = "camera" | "screen";
type CameraDevice = { deviceId: string; label: string };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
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
};

const modeLabels: Record<Mode, string> = {
  price: "Live Price",
  ask: "General",
  build: "Project Builder",
};

const emptyMemories: MemoryItem[] = [];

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
  const [cameraDeviceId, setCameraDeviceId] = useState("");
  const [cameraDevices, setCameraDevices] = useState<CameraDevice[]>([]);
  const [visualRequested, setVisualRequested] = useState(false);
  const [mode, setMode] = useState<Mode>("ask");
  const [live, setLive] = useState(false);
  const [liveConnecting, setLiveConnecting] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [status, setStatus] = useState("Ready");
  const [transcript, setTranscript] = useState("Ask a question, check a price, or start planning a project.");
  const [context, setContext] = useState("");
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memoryConfigured, setMemoryConfigured] = useState(false);
  const [streamActive, setStreamActive] = useState(false);
  const [sensorsEnabled, setSensorsEnabled] = useState(false);
  const [sensorReadout, setSensorReadout] = useState("Sensors off");
  const [analysis, setAnalysis] = useState<{ title: string; text: string } | null>(null);
  const [capturedFrame, setCapturedFrame] = useState<string | null>(null);
  const [installEvent, setInstallEvent] = useState<Event | null>(null);
  const [notice, setNotice] = useState("");
  const [prompt, setPrompt] = useState("");
  const [promptBusy, setPromptBusy] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionStorageMode, setSessionStorageMode] = useState<"loading" | "cloud" | "local">("loading");
  const mutedRef = useRef(muted);
  const speakerOnRef = useRef(speakerOn);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const applyPreferences = useCallback((preferences: SessionPreferences) => {
    if (["price", "ask", "build"].includes(preferences.mode)) setMode(preferences.mode);
    if (["camera", "screen"].includes(preferences.source)) setSource(preferences.source);
    if (preferences.camera === "environment" || preferences.camera === "user") setCamera(preferences.camera);
    if (typeof preferences.muted === "boolean") setMuted(preferences.muted);
    if (typeof preferences.speakerOn === "boolean") setSpeakerOn(preferences.speakerOn);
    if (typeof preferences.context === "string") setContext(preferences.context);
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
      let savedId: string;
      try {
        savedId = localStorage.getItem("smart-ai-session-id") ?? crypto.randomUUID();
        localStorage.setItem("smart-ai-session-id", savedId);
      } catch {
        savedId = crypto.randomUUID();
        setNotice("Browser storage is unavailable; this conversation will not be saved.");
      }
      if (active) setSessionId(savedId);
      const restoreLocal = () => {
        try {
          const localSettings = localStorage.getItem("smart-ai-session-settings");
          if (localSettings) applyPreferences(JSON.parse(localSettings) as SessionPreferences);
          const localLogs = localStorage.getItem("smart-ai-session-logs");
          const logs = localLogs ? JSON.parse(localLogs) as SessionLog[] : [];
          if (logs.length) setTranscript(logs.map((entry) => `${entry.role === "user" ? "You" : "Smart AI"}: ${entry.content}`).join("\n\n"));
        } catch {
          setNotice("Saved local session data could not be read. You can continue with a new conversation.");
        }
        if (active) setSessionStorageMode("local");
      };
      try {
        const response = await fetch(`/api/session?sessionId=${encodeURIComponent(savedId)}`, { cache: "no-store" });
        const payload = await readApiPayload<{
          configured?: boolean;
          logs?: SessionLog[];
          settings?: SessionPreferences | null;
          error?: string;
        }>(response, "Session API");
        if (response.ok && payload.configured) {
          if (payload.settings) applyPreferences(payload.settings);
          const logs = payload.logs ?? [];
          if (logs.length) setTranscript(logs.map((entry) => `${entry.role === "user" ? "You" : "Smart AI"}: ${entry.content}`).join("\n\n"));
          setSessionStorageMode("cloud");
        } else {
          restoreLocal();
        }
        if (active) setSessionReady(true);
      } catch {
        restoreLocal();
        if (active) setSessionReady(true);
      }
    };
    void restoreSession();
    return () => { active = false; };
  }, [applyPreferences]);

  useEffect(() => {
    if (!sessionReady || !sessionId) return;
    const settings: SessionPreferences = { mode, source, camera, muted, speakerOn, context };
    if (sessionStorageMode === "local") {
      try {
        localStorage.setItem("smart-ai-session-settings", JSON.stringify(settings));
      } catch {
        setNotice("Session preferences could not be saved on this device.");
      }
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
    }).catch(() => {
      setSessionStorageMode("local");
      try {
        localStorage.setItem("smart-ai-session-settings", JSON.stringify(settings));
      } catch {
        setNotice("Cloud session is unavailable and preferences could not be saved on this device.");
      }
    });
  }, [sessionId, sessionReady, sessionStorageMode, mode, source, camera, muted, speakerOn, context]);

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
    const saveLocal = () => {
      const previous = JSON.parse(localStorage.getItem("smart-ai-session-logs") ?? "[]") as SessionLog[];
      localStorage.setItem("smart-ai-session-logs", JSON.stringify([...previous, item].slice(-100)));
      setSessionStorageMode("local");
    };
    if (sessionStorageMode === "local") {
      try {
        saveLocal();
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
    } catch {
      try {
        saveLocal();
      } catch {
        setNotice("Cloud session is unavailable and conversation history could not be saved on this device.");
      }
    }
  }, [mode, sessionId, sessionStorageMode]);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreamActive(false);
  }, []);

  const attachStream = useCallback((stream: MediaStream) => {
    stopTracks();
    streamRef.current = stream;
    setCapturedFrame(null);
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.muted = true;
      void videoRef.current.play().catch(() => undefined);
    }
    setStreamActive(true);
  }, [stopTracks]);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice("Camera access is unavailable in this browser.");
      return;
    }
    setStatus("Requesting camera...");
    try {
      let stream: MediaStream;
      const video: MediaTrackConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        ...(cameraDeviceId ? { deviceId: { exact: cameraDeviceId } } : { facingMode: { ideal: camera } }),
      };
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotAllowedError") throw error;
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      attachStream(stream);
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameraDevices(devices.filter((device) => device.kind === "videoinput").map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Camera ${index + 1}`,
      })));
      setStatus("Camera ready");
      setNotice("");
    } catch (error) {
      setNotice(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in browser settings."
        : "No available camera could be started.");
      setStatus("Camera unavailable");
    }
  }, [attachStream, camera, cameraDeviceId]);

  useEffect(() => {
    if (source === "camera" && visualRequested) void startCamera();
    if (source !== "camera") stopTracks();
  }, [source, camera, startCamera, stopTracks, visualRequested]);

  useEffect(() => {
    if (!sensorsEnabled) return;
    const onOrientation = (event: DeviceOrientationEvent) => {
      const heading = event.alpha === null ? "—" : `${Math.round(event.alpha)}°`;
      const tilt = event.beta === null ? "—" : `${Math.round(event.beta)}°`;
      setSensorReadout(`Heading ${heading} · tilt ${tilt}`);
    };
    const onMotion = (event: DeviceMotionEvent) => {
      const acceleration = event.accelerationIncludingGravity;
      if (acceleration) {
        setSensorReadout(`Motion ${Math.round(acceleration.x ?? 0)}, ${Math.round(acceleration.y ?? 0)}, ${Math.round(acceleration.z ?? 0)}`);
      }
    };
    window.addEventListener("deviceorientation", onOrientation);
    window.addEventListener("devicemotion", onMotion);
    return () => {
      window.removeEventListener("deviceorientation", onOrientation);
      window.removeEventListener("devicemotion", onMotion);
    };
  }, [sensorsEnabled]);

  const toggleSensors = async () => {
    if (sensorsEnabled) {
      setSensorsEnabled(false);
      setSensorReadout("Sensors off");
      return;
    }
    try {
      const motionPermission = (DeviceMotionEvent as typeof DeviceMotionEvent & {
        requestPermission?: () => Promise<PermissionState>;
      }).requestPermission;
      const orientationPermission = (DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<PermissionState>;
      }).requestPermission;
      if (motionPermission && await motionPermission.call(DeviceMotionEvent) !== "granted") {
        throw new Error("Motion sensor permission was not granted.");
      }
      if (orientationPermission && await orientationPermission.call(DeviceOrientationEvent) !== "granted") {
        throw new Error("Orientation sensor permission was not granted.");
      }
      setSensorsEnabled(true);
      setSensorReadout("Waiting for sensor data…");
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Phone sensors are unavailable or permission was denied.");
    }
  };

  const toggleDictation = () => {
    if (dictating) {
      recognitionRef.current?.stop();
      return;
    }
    const speechWindow = window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setNotice("Voice typing is not supported in this browser. You can still type or paste a message.");
      return;
    }
    const recognition = new Recognition();
    recognition.lang = navigator.language;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const spokenText = event.results[0]?.[0]?.transcript?.trim();
      if (spokenText) setPrompt(spokenText);
    };
    recognition.onerror = () => {
      setNotice("Voice typing could not start. Check microphone permission or type your message instead.");
    };
    recognition.onend = () => {
      setDictating(false);
      recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setDictating(true);
      setNotice("");
    } catch {
      recognitionRef.current = null;
      setNotice("Voice typing could not start. Check microphone permission or type your message instead.");
    }
  };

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
    const hasActiveVideo = streamRef.current?.getVideoTracks().some((track) => track.readyState === "live");
    if (!video || !hasActiveVideo || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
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

  const takeSnapshot = () => {
    const frame = captureFrame();
    if (!frame) {
      setNotice("Start a camera or screen preview before capturing a frame.");
      return;
    }
    setCapturedFrame(frame);
    setNotice("Frame captured. Your next message will include it.");
  };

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

  useEffect(() => () => {
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null;
      recognitionRef.current.onerror = null;
      recognitionRef.current.onend = null;
      recognitionRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    socketRef.current?.close();
    processorRef.current?.disconnect();
    micTrackRef.current?.stop();
    if (frameTimerRef.current !== null) window.clearInterval(frameTimerRef.current);
    if (liveTimeoutRef.current !== null) window.clearTimeout(liveTimeoutRef.current);
    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      void audioContextRef.current.close();
    }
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
                parts: [{ text: `You are Smart AI. Give concise, accessible, privacy-preserving assistance in ${modeLabels[mode]} mode. User context: ${context.trim() || "none"}. Do not identify people. Distinguish observations from uncertainty.` }],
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
            setAnalysis({ title: modeLabels[mode], text });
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
    setNotice("");
    setStatus("Analyzing...");
    try {
      const image = capturedFrame ?? captureFrame();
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
      setCapturedFrame(null);
      if (speakerOnRef.current && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(payload.text ?? ""));
      }
      setTranscript((current) => `${current ? `${current}\n\n` : ""}Smart AI: ${payload.text ?? ""}`);
      void saveSessionLog("assistant", payload.text ?? "");
      setStatus("Analysis complete");
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Analysis failed.");
      setStatus("Analysis unavailable");
      return false;
    } finally {
      setPromptBusy(false);
    }
  };

  const sendPrompt = async () => {
    const text = prompt.trim();
    if (!text) return;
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
        const items = saved ? JSON.parse(saved) as MemoryItem[] : emptyMemories;
        const normalizedQuery = query.trim().toLocaleLowerCase();
        setMemories(normalizedQuery
          ? items.filter((item) => `${item.title} ${item.summary} ${item.tag ?? ""}`.toLocaleLowerCase().includes(normalizedQuery))
          : items);
      }
    } catch (error) {
      setMemoryConfigured(false);
      try {
        const saved = localStorage.getItem("smart-ai-memory");
        const items = saved ? JSON.parse(saved) as MemoryItem[] : emptyMemories;
        const normalizedQuery = query.trim().toLocaleLowerCase();
        setMemories(normalizedQuery
          ? items.filter((item) => `${item.title} ${item.summary} ${item.tag ?? ""}`.toLocaleLowerCase().includes(normalizedQuery))
          : items);
      } catch {
        setMemories(emptyMemories);
        setNotice(error instanceof Error ? error.message : "Memory could not be loaded.");
      }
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
    const saveLocally = () => {
      const previous = JSON.parse(localStorage.getItem("smart-ai-memory") ?? "[]") as MemoryItem[];
      const next = [{
        id: crypto.randomUUID(),
        ...item,
        created_at: new Date().toISOString(),
      }, ...previous].slice(0, 100);
      setMemories(next);
      localStorage.setItem("smart-ai-memory", JSON.stringify(next));
      setMemoryConfigured(false);
    };
    if (!memoryConfigured) {
      try {
        saveLocally();
        setNotice("Saved to this device.");
      } catch {
        setNotice("This answer could not be saved in browser storage.");
      }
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
        saveLocally();
        setNotice(`${payload.error ?? "Cloud memory unavailable."} Saved to this device.`);
        return;
      }
      await loadMemory(memoryQuery);
      setNotice("Saved to Supabase memory.");
    } catch {
      try {
        saveLocally();
        setNotice("Cloud memory unavailable; saved to this device.");
      } catch {
        setNotice("Cloud memory is unavailable and this answer could not be saved locally.");
      }
    }
  };

  const installPwa = async () => {
    if (!installEvent) {
      setNotice("Use the browser menu and choose Install app or Add to Home Screen.");
      return;
    }
    const prompt = installEvent as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
    try {
      await prompt.prompt();
      await prompt.userChoice;
      setInstallEvent(null);
    } catch {
      setNotice("The app could not be installed from this browser. Use its menu to add Smart AI to your home screen.");
    }
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark"><Sparkles size={18} /></span><span>Smart AI</span></div>
        <div className="top-actions">
          <span className={`live-pill ${live ? "active" : ""}`}><span className={live ? "record-dot" : "idle-dot"} />{live ? "VOICE LIVE" : status}</span>
          <button className="icon-button" aria-label="Install Smart AI" title="Install app" onClick={installPwa}><Download size={18} /></button>
        </div>
      </header>

      <section className="workspace">
        <div className="source-tabs" role="tablist" aria-label="Visual source">
          <button className={source === "camera" ? "active" : ""} role="tab" aria-selected={source === "camera"} onClick={() => {
            setVisualRequested(true);
            setSource("camera");
          }}><Camera size={17} /><span>Camera</span></button>
          <button className={source === "screen" ? "active" : ""} role="tab" aria-selected={source === "screen"} onClick={() => {
            setSource("screen");
            void startScreen();
          }}><MonitorUp size={17} /><span>Screen share</span></button>
          <button className={sensorsEnabled ? "active" : ""} aria-pressed={sensorsEnabled} onClick={() => void toggleSensors()}>
            <Activity size={17} /><span>Sensors</span>
          </button>
        </div>

        {sensorsEnabled && <div className="sensor-readout"><Activity size={15} />{sensorReadout}</div>}

        <div className={`vision-card ${source === "screen" ? "screen-preview" : ""} ${streamActive ? "has-stream" : ""}`}>
          <video ref={videoRef} playsInline autoPlay muted />
          {!streamActive && (
            <div className="empty-vision">
              {source === "camera" ? <Camera size={34} /> : <MonitorUp size={34} />}
              <strong>{source === "camera" ? "Ready when you are" : "No screen selected"}</strong>
              <span>{source === "camera" ? "Allow camera access for live visual context" : "Choose a window or screen to share"}</span>
            </div>
          )}
          <div className="scan-grid" aria-hidden />
          <div className="vision-status"><span className={streamActive ? "record-dot" : "idle-dot"} />{streamActive ? (source === "camera" ? "Camera connected" : "Screen connected") : "Visual context optional"}</div>
          {source === "camera" && (
            <div className="camera-actions">
              {cameraDevices.length > 1 && <select aria-label="Choose camera" value={cameraDeviceId} onChange={(event) => setCameraDeviceId(event.target.value)}>
                <option value="">Default camera</option>
                {cameraDevices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>}
              {streamActive && <button className="flip-button" onClick={takeSnapshot} aria-label="Capture frame" title="Capture frame"><Camera size={17} /></button>}
              <button className="flip-button" onClick={() => { setCameraDeviceId(""); setCamera(camera === "environment" ? "user" : "environment"); }} aria-label="Switch camera">
                <RotateCcw size={18} />
              </button>
              {streamActive && <button className="flip-button" onClick={() => { stopTracks(); setVisualRequested(false); setStatus("Camera stopped"); }} aria-label="Stop camera" title="Stop camera"><Square size={16} /></button>}
            </div>
          )}
          {source === "screen" && streamActive && (
            <div className="camera-actions">
              <button className="flip-button" onClick={takeSnapshot} aria-label="Capture frame" title="Capture frame"><Camera size={17} /></button>
              <button className="flip-button" onClick={() => { stopTracks(); setStatus("Screen sharing stopped"); }} aria-label="Stop screen share" title="Stop screen share"><Square size={16} /></button>
            </div>
          )}
        </div>

        <div className="live-tools">
          <button className={live ? "active" : ""} onClick={startLive} disabled={liveConnecting}>
            {live ? <Square size={15} /> : liveConnecting ? <span className="spinner" /> : <AudioLines size={15} />}
            {live ? "Stop live conversation" : liveConnecting ? "Connecting…" : "Start live conversation"}
          </button>
          {live && <>
            <button onClick={() => setMuted((value) => !value)} aria-label={muted ? "Unmute microphone" : "Mute microphone"}>{muted ? <MicOff size={16} /> : <Mic size={16} />}{muted ? "Unmute" : "Mute"}</button>
            <button onClick={interrupt} aria-label="Interrupt response"><CircleStop size={16} />Interrupt</button>
          </>}
        </div>

        <section className="conversation panel">
          <div className="panel-heading compact">
            <h2><AudioLines size={17} />Conversation</h2>
            <button className="text-button" onClick={() => setTranscript("")}>Clear</button>
          </div>
          <div className="transcript" aria-live="polite">{transcript}</div>
        </section>

        <nav className="mode-grid" aria-label="Assistant mode">
          {(["ask", "price", "build"] as const).map((value) => (
            <button key={value} className={mode === value ? "active" : ""} onClick={() => setMode(value)} aria-pressed={mode === value}>
              {value === "ask" ? "Ask" : value === "price" ? "Price check" : "Project build"}
            </button>
          ))}
        </nav>

        {analysis && <section className="answer-actions">
          <span>{analysis.title} answer</span>
          <button onClick={saveMemory}><History size={15} />Save</button>
        </section>}

        <details className="more-options">
          <summary>More options <ChevronDown size={15} /></summary>
          <label className="context-row">
            <span>Context</span>
            <input value={context} onChange={(event) => setContext(event.target.value)} placeholder="Location, currency, or project details" aria-label="Additional context" />
          </label>
          <div className="memory-panel">
            <div className="memory-heading"><strong>Saved answers</strong><span>{memoryConfigured ? "Cloud" : "On this device"}</span></div>
            <div className="search-row"><Search size={16} /><input value={memoryQuery} onChange={(event) => setMemoryQuery(event.target.value)} onKeyDown={(event) => event.key === "Enter" && void loadMemory(memoryQuery)} placeholder="Search saved answers" aria-label="Search memory" /><button onClick={() => void loadMemory(memoryQuery)} aria-label="Search"><Send size={15} /></button></div>
            <div className="memory-list">
              {memories.slice(0, 5).map((item) => (
                <button key={item.id} className="memory-item" onClick={() => setAnalysis({ title: modeLabels[item.mode as Mode] ?? "Saved answer", text: item.summary })}>
                  <span><strong>{item.title}</strong><small>{new Date(item.created_at).toLocaleDateString()}</small></span><ChevronDown size={14} />
                </button>
              ))}
              {memories.length === 0 && <p className="empty-memory">No saved answers yet.</p>}
            </div>
          </div>
          <button className="audio-toggle" onClick={() => setSpeakerOn((value) => !value)} aria-pressed={speakerOn}>
            {speakerOn ? <Volume2 size={17} /> : <VolumeX size={17} />}{speakerOn ? "Spoken answers on" : "Spoken answers off"}
          </button>
        </details>
      </section>

      <form className="prompt-composer" onSubmit={(event) => {
        event.preventDefault();
        void sendPrompt();
      }}>
        <button type="button" className={`composer-mic ${dictating ? "active" : ""}`} onClick={toggleDictation} aria-label={dictating ? "Stop voice typing" : "Start voice typing"} title="Voice typing">
          {dictating ? <Check size={18} /> : <Mic size={19} />}
        </button>
        <input id="smart-ai-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask anything — visuals optional" autoComplete="off" aria-label="Ask Smart AI" />
        <button type="submit" disabled={!prompt.trim() || promptBusy} aria-label="Send prompt">{promptBusy ? <span className="spinner" /> : <Send size={18} />}</button>
      </form>

      {notice && <div className="notice" role="status"><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}
    </main>
  );
}
