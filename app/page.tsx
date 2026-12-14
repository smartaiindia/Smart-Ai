"use client";

import {
  Activity, AudioLines, Bluetooth, Camera, Cast, ChevronDown, History, ImagePlus, MapPin, Mic, MicOff,
  MonitorUp, RotateCcw, Search, Send, Sparkles, Square, Sun, Volume2, VolumeX, X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAudioAndBluetooth } from "@/hooks/useAudioAndBluetooth";
import { useDeviceSensors } from "@/hooks/useDeviceSensors";
import { useMultiCameraStream, type VisualSource } from "@/hooks/useMultiCameraStream";
import { useSavedMemory } from "@/hooks/useSavedMemory";
import { useSmartAiLive } from "@/hooks/useSmartAiLive";
import type { Mode } from "@/lib/client/types";

const MODE_LABELS: Record<Mode, string> = {
  truth: "Truth Scanner",
  price: "Live Price",
  awareness: "Situational",
  ask: "General",
  build: "Project Builder",
};

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type SessionLog = { role: "user" | "assistant"; content: string; mode: Mode; created_at: string };
type SessionPreferences = {
  mode: Mode;
  source: VisualSource;
  camera: "environment" | "user";
  muted: boolean;
  speakerOn: boolean;
  context: string;
};

export default function SmartAIPage() {
  const [mode, setMode] = useState<Mode>("build");
  const [source, setSource] = useState<VisualSource>("camera");
  const [context, setContext] = useState("");
  const [prompt, setPrompt] = useState("");
  const [analysis, setAnalysis] = useState<{ title: string; text: string } | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const speechFinishRef = useRef<(() => void) | null>(null);
  const [notice, setNotice] = useState("");
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [cyberTheme, setCyberTheme] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionStorageMode, setSessionStorageMode] = useState<"loading" | "cloud" | "local">("loading");
  const camera = useMultiCameraStream();
  const sensors = useDeviceSensors();
  const audio = useAudioAndBluetooth();
  const memory = useSavedMemory();
  const captureCameraFrame = camera.captureFrame;

  const saveLocalLog = useCallback((item: SessionLog) => {
    try {
      const entries = JSON.parse(localStorage.getItem("smart-ai-session-logs") ?? "[]") as SessionLog[];
      localStorage.setItem("smart-ai-session-logs", JSON.stringify([...entries, item].slice(-100)));
      setSessionStorageMode("local");
    } catch {
      setNotice("Conversation could not be saved in browser storage.");
    }
  }, []);

  const onLog = useCallback(async (role: "user" | "assistant", content: string) => {
    if (!content.trim()) return;
    const item: SessionLog = { role, content: content.trim().slice(0, 4000), mode, created_at: new Date().toISOString() };
    if (!sessionId || sessionStorageMode !== "cloud") {
      saveLocalLog(item);
      return;
    }
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "log", sessionId, role, content: item.content, mode }),
      });
      if (!response.ok) throw new Error("Cloud session history is unavailable.");
    } catch {
      saveLocalLog(item);
    }
  }, [mode, saveLocalLog, sessionId, sessionStorageMode]);

  const stopSpeaking = useCallback(() => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    speechFinishRef.current?.();
  }, []);
  const onSpeak = useCallback((text: string, force = false): Promise<void> => new Promise((resolve) => {
    if ((!audio.speakerOn && !force) || !("speechSynthesis" in window)) {
      resolve();
      return;
    }
    stopSpeaking();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "hi-IN";
    const hindiVoice = window.speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith("hi-in"))
      ?? window.speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith("hi"));
    if (hindiVoice) utterance.voice = hindiVoice;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      if (speechFinishRef.current === finish) speechFinishRef.current = null;
      resolve();
    };
    const timer = window.setTimeout(finish, 120_000);
    speechFinishRef.current = finish;
    utterance.onend = finish;
    utterance.onerror = finish;
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  }), [audio.speakerOn, stopSpeaking]);
  const captureFrame = useCallback(() => selectedImage ?? captureCameraFrame(), [captureCameraFrame, selectedImage]);

  const live = useSmartAiLive({
    mode,
    context,
    speakerOn: audio.speakerOn,
    captureFrame,
    captureLiveFrame: captureCameraFrame,
    onDraft: setPrompt,
    onAnalysis: (title, text) => setAnalysis({ title, text }),
    onLog,
    onSpeak,
    onStopSpeaking: stopSpeaking,
    onNotice: setNotice,
  });
  const { setFacing } = camera;
  const { setMuted, setTranscript } = live;
  const { setSpeakerOn } = audio;

  const applyPreferences = useCallback((preferences: SessionPreferences) => {
    if (["truth", "price", "awareness", "ask", "build"].includes(preferences.mode)) setMode(preferences.mode);
    if (["camera", "screen"].includes(preferences.source)) setSource(preferences.source);
    if (preferences.camera === "environment" || preferences.camera === "user") setFacing(preferences.camera);
    if (typeof preferences.muted === "boolean") setMuted(preferences.muted);
    if (typeof preferences.speakerOn === "boolean") setSpeakerOn(preferences.speakerOn);
    if (typeof preferences.context === "string") setContext(preferences.context);
  }, [setFacing, setMuted, setSpeakerOn]);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    let active = true;
    const restore = async () => {
      let id = "";
      let localSettings: SessionPreferences | null = null;
      let localLogs: SessionLog[] = [];
      try {
        id = localStorage.getItem("smart-ai-session-id") ?? crypto.randomUUID();
        localStorage.setItem("smart-ai-session-id", id);
        const settings = localStorage.getItem("smart-ai-session-settings");
        if (settings) localSettings = JSON.parse(settings) as SessionPreferences;
        const logs = localStorage.getItem("smart-ai-session-logs");
        if (logs) localLogs = JSON.parse(logs) as SessionLog[];
      } catch {
        setNotice("Browser storage is unavailable; this conversation will stay in memory only.");
      }
      if (active && id) setSessionId(id);
      const restoreLocal = () => {
        if (!active) return;
        if (localSettings) applyPreferences(localSettings);
        if (localLogs.length) setTranscript(localLogs.map((entry) => `${entry.role === "user" ? "You" : "Smart AI"}: ${entry.content}`).join("\n\n"));
        setSessionStorageMode("local");
        setSessionReady(true);
      };
      if (!id) {
        restoreLocal();
        return;
      }
      try {
        const response = await fetch(`/api/session?sessionId=${encodeURIComponent(id)}`, { cache: "no-store" });
        const payload = await response.json() as { configured?: boolean; logs?: SessionLog[]; settings?: SessionPreferences | null };
        if (response.ok && payload.configured) {
          if (payload.settings) applyPreferences(payload.settings);
          if (payload.logs?.length) setTranscript(payload.logs.map((entry) => `${entry.role === "user" ? "You" : "Smart AI"}: ${entry.content}`).join("\n\n"));
          if (active) {
            setSessionStorageMode("cloud");
            setSessionReady(true);
          }
        } else {
          restoreLocal();
        }
      } catch {
        restoreLocal();
      }
    };
    void restore();
    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, [applyPreferences, setTranscript]);

  useEffect(() => {
    if (!sessionReady || !sessionId) return;
    const settings: SessionPreferences = { mode, source, camera: camera.camera, muted: live.muted, speakerOn: audio.speakerOn, context };
    if (sessionStorageMode === "local") {
      try {
        localStorage.setItem("smart-ai-session-settings", JSON.stringify(settings));
      } catch {
        setNotice("Session preferences could not be saved on this device.");
      }
      return;
    }
    if (sessionStorageMode !== "cloud") return;
    void fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "settings", sessionId, settings }),
    }).then((response) => {
      if (!response.ok) throw new Error("Session preferences could not be saved.");
    }).catch(() => {
      setSessionStorageMode("local");
      try {
        localStorage.setItem("smart-ai-session-settings", JSON.stringify(settings));
      } catch {
        setNotice("Cloud session is unavailable and preferences could not be saved on this device.");
      }
    });
  }, [audio.speakerOn, camera.camera, context, live.muted, mode, sessionId, sessionReady, sessionStorageMode, source]);

  useEffect(() => {
    if (camera.error) setNotice(camera.error);
  }, [camera.error]);

  useEffect(() => {
    if (memory.notice) setNotice(memory.notice);
  }, [memory.notice]);

  const install = async () => {
    if (!installEvent) {
      setNotice("Use the browser menu and choose Install app or Add to Home Screen.");
      return;
    }
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  };

  const submitPrompt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sent = await live.sendPrompt(prompt);
    if (sent) setPrompt("");
  };

  const chooseImage = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNotice("कृपया कोई तस्वीर या स्क्रीनशॉट चुनें।");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setNotice("तस्वीर 5 MB से छोटी चुनें।");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setSelectedImage(reader.result);
        setNotice("तस्वीर तैयार है। अब अपना प्रश्न लिखें या बोलें।");
      } else {
        setNotice("तस्वीर पढ़ी नहीं जा सकी। दूसरी तस्वीर चुनें।");
      }
    };
    reader.onerror = () => setNotice("तस्वीर पढ़ी नहीं जा सकी। दूसरी तस्वीर चुनें।");
    reader.readAsDataURL(file);
  };

  const saveAnalysis = () => {
    if (!analysis?.text.trim()) {
      memory.setNotice("Analyze a scene or ask a question before saving.");
      return;
    }
    void memory.save({
      title: analysis.title || `${MODE_LABELS[mode]} memory`,
      mode,
      summary: analysis.text,
      tag: context.trim().slice(0, 120) || null,
      price: mode === "price" ? context.trim().slice(0, 120) || null : null,
    });
  };

  const clearConversation = async () => {
    if (sessionStorageMode === "cloud" && sessionId) {
      try {
        const response = await fetch("/api/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: "clear", sessionId }),
        });
        if (!response.ok) throw new Error("Cloud conversation could not be cleared.");
      } catch {
        setNotice("Cloud history could not be cleared. Check your connection and try again.");
        return;
      }
    }
    try {
      localStorage.removeItem("smart-ai-session-logs");
    } catch {
      setNotice("Conversation could not be cleared from browser storage.");
      return;
    }
    live.setTranscript("");
  };

  const selectSource = (next: VisualSource) => {
    setSource(next);
    if (next === "camera") void camera.startCamera();
    else void camera.stop();
  };

  return (
    <main className={`app-shell ${cyberTheme ? "cyber-theme" : "light-theme"}`}>
      <header className="topbar">
        <div className="brand"><span className="brand-mark"><Sparkles size={18} /></span><span>Smart AI</span></div>
        <div className="top-actions">
          <span className={`live-pill ${live.live ? "active" : ""}`}><span className={live.live ? "record-dot" : "idle-dot"} />{live.live ? "VOICE LIVE" : live.status}</span>
          <button className="icon-button" onClick={() => setCyberTheme((value) => !value)} aria-label={cyberTheme ? "Switch to light theme" : "Switch to Cyber Blue theme"} title="Toggle theme"><Sun size={18} /></button>
          <button className="icon-button" onClick={() => void install()} aria-label="Install Smart AI" title="Install app"><Sparkles size={17} /></button>
        </div>
      </header>

      <section className="workspace">
        <div className="source-tabs" role="tablist" aria-label="Smart AI tools">
          <button className={source === "camera" ? "active" : ""} role="tab" aria-selected={source === "camera"} onClick={() => selectSource("camera")}><Camera size={17} /><span>Camera</span></button>
          <button className={source === "screen" ? "active" : ""} role="tab" aria-selected={source === "screen"} onClick={() => { setSource("screen"); void camera.startScreen(); }}><MonitorUp size={17} /><span>Screen share</span></button>
          <button className={sensors.enabled ? "active" : ""} aria-pressed={sensors.enabled} onClick={() => void sensors.toggle()}><Activity size={17} /><span>Sensors</span></button>
          <button className={devicesOpen ? "active" : ""} aria-expanded={devicesOpen} onClick={() => setDevicesOpen((open) => !open)}><Bluetooth size={17} /><span>Bluetooth / Projector</span></button>
          <button className={selectedImage ? "active" : ""} onClick={() => imageInputRef.current?.click()} aria-label="तस्वीर या स्क्रीनशॉट चुनें"><ImagePlus size={17} /><span>तस्वीर चुनें</span></button>
        </div>
        <input ref={imageInputRef} className="visually-hidden" type="file" accept="image/*" onChange={(event) => {
          chooseImage(event.target.files?.[0]);
          event.target.value = "";
        }} />

        {devicesOpen && (
          <aside className="device-guide">
            <div className="guide-icon"><Bluetooth size={18} /><Cast size={18} /></div>
            <div>
              <strong>Audio and projector</strong>
              <p>{audio.audioStatus}{audio.bluetoothStatus ? ` · ${audio.bluetoothStatus}` : ""}</p>
              <div className="device-buttons">
                <button onClick={() => void audio.scanBluetooth()}><Bluetooth size={15} />Scan Bluetooth</button>
                <button onClick={() => void audio.toggleProjector()}><Cast size={15} />{audio.projectorOn ? "Exit projector view" : "Projector view"}</button>
              </div>
            </div>
            <button className="close-guide" onClick={() => setDevicesOpen(false)} aria-label="Close device controls">×</button>
          </aside>
        )}

        {(sensors.enabled || sensors.availability !== "Sensors off" || sensors.location) && (
          <div className="sensor-readout"><Activity size={15} /><span>{sensors.readout || sensors.availability}{sensors.location ? ` · ${sensors.location}` : ""}</span><button onClick={sensors.requestLocation}><MapPin size={14} />Location</button></div>
        )}

        <div className={`vision-card ${source === "screen" ? "screen-preview" : ""} ${camera.streamActive ? "has-stream" : ""}`}>
          <video ref={camera.videoRef} playsInline autoPlay muted />
          {selectedImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="selected-image-preview" src={selectedImage} alt="चुनी हुई तस्वीर" />
          )}
          {camera.externalKind === "image" && (
            // Native images support MJPEG/IP camera endpoints that Next Image cannot optimize.
            // eslint-disable-next-line @next/next/no-img-element
            <img ref={camera.externalImageRef} className="external-preview" alt="External camera stream" />
          )}
          {!camera.streamActive && !selectedImage && (
            <div className="empty-vision">
              {source === "camera" ? <Camera size={34} /> : <MonitorUp size={34} />}
              <strong>{source === "camera" ? "Camera ready when you are" : "Choose a screen to share"}</strong>
              <span>{source === "camera" ? "Visual context is optional" : "Select a window, tab, or display"}</span>
            </div>
          )}
          <div className="scan-grid" aria-hidden />
          <div className="vision-status"><span className={camera.streamActive ? "record-dot" : "idle-dot"} />{selectedImage ? "Photo ready" : camera.streamActive ? (camera.externalConnected ? "External camera connected" : source === "camera" ? "Camera connected" : "Screen connected") : "Visual context optional"}</div>
          {selectedImage && <button className="remove-image" onClick={() => setSelectedImage(null)}><X size={14} />तस्वीर हटाएँ</button>}
          {source === "camera" && (
            <div className="camera-actions">
              <select aria-label="Choose camera" value={camera.cameraDeviceId} onChange={(event) => camera.selectCamera(event.target.value)}>
                <option value="">Default camera</option>
                {camera.cameraDevices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>
              <button className="flip-button" onClick={camera.switchCamera} aria-label="Switch camera"><RotateCcw size={18} /></button>
              {camera.streamActive && <button className="flip-button" onClick={camera.stop} aria-label="Stop camera">×</button>}
            </div>
          )}
        </div>

        {source === "camera" && (
          <div className="external-camera">
            <label htmlFor="external-camera-url">IP / ESP32 camera URL</label>
            <div className="url-row">
              <input id="external-camera-url" type="url" value={camera.externalUrl} onChange={(event) => camera.setExternalUrl(event.target.value)} placeholder="http://192.168.1.20/stream" />
              <button onClick={() => void camera.connectExternal()}><Camera size={15} />Connect</button>
            </div>
          </div>
        )}

        <section className="conversation panel">
          <div className="panel-heading compact"><h2><AudioLines size={17} />Conversation</h2><button className="text-button" onClick={() => void clearConversation()}>Clear</button></div>
          <div className="transcript" aria-live="polite">{live.transcript}</div>
        </section>

        <nav className="mode-grid" aria-label="Assistant mode">
          {(["ask", "price", "build"] as const).map((value) => <button key={value} className={mode === value ? "active" : ""} onClick={() => setMode(value)} aria-pressed={mode === value}>{value === "ask" ? "Ask" : value === "price" ? "Price check" : "Project build"}</button>)}
        </nav>

        {analysis && <section className="answer-actions"><span>{analysis.title} answer</span><div><button onClick={() => void onSpeak(live.lastAnswer, true)} disabled={!live.lastAnswer}><RotateCcw size={15} />फिर सुनें</button><button onClick={saveAnalysis}><History size={15} />Save answer</button></div></section>}

        <details className="more-options">
          <summary>More options <ChevronDown size={15} /></summary>
          <label className="context-row"><span>Context</span><input value={context} onChange={(event) => setContext(event.target.value)} placeholder="Location, currency, or project details" aria-label="Additional context" /></label>
          <div className="memory-panel">
            <div className="memory-heading"><strong>Saved answers</strong><span>{memory.cloudConfigured ? "Cloud + device" : "On this device"}</span></div>
            <div className="search-row"><Search size={16} /><input value={memory.query} onChange={(event) => memory.setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void memory.search(); } }} placeholder="Search saved answers" aria-label="Search memory" /><button onClick={() => void memory.search()} aria-label="Search"><Send size={15} /></button></div>
            <div className="memory-list">
              {memory.items.slice(0, 5).map((item) => <button key={item.id} className="memory-item" onClick={() => setAnalysis(memory.loadItem(item))}><span><strong>{item.title}</strong><small>{new Date(item.created_at).toLocaleDateString()}</small></span><ChevronDown size={14} /></button>)}
              {memory.items.length === 0 && <p className="empty-memory">No saved answers yet.</p>}
            </div>
          </div>
          <button className="audio-toggle" onClick={audio.toggleSpeaker} aria-pressed={audio.speakerOn}>{audio.speakerOn ? <Volume2 size={17} /> : <VolumeX size={17} />}{audio.speakerOn ? "Spoken answers on" : "Spoken answers off"}</button>
        </details>
      </section>

      <div className="live-tools">
        <button onClick={live.toggleSpeechRecognition} aria-pressed={live.listening} aria-label={live.listening ? "हैंड्स-फ़्री बातचीत बंद करें" : "हैंड्स-फ़्री बातचीत शुरू करें"}>{live.listening ? <MicOff size={16} /> : <Mic size={16} />}{live.listening ? "सुन रहा है…" : "हैंड्स-फ़्री"}</button>
        {live.live && <><button onClick={live.toggleMute} aria-label={live.muted ? "Unmute microphone" : "Mute microphone"}>{live.muted ? <MicOff size={16} /> : <Mic size={16} />}{live.muted ? "Unmute" : "Mute"}</button><button onClick={live.interrupt} aria-label="Interrupt response"><Square size={15} />Interrupt</button></>}
      </div>

      <form className="prompt-composer" onSubmit={(event) => void submitPrompt(event)}>
        <button type="button" className={`composer-mic ${live.live ? "active" : ""}`} onClick={() => void live.startLive()} disabled={live.connecting} aria-label={live.live ? "Stop voice conversation" : "Start voice conversation"}>{live.live ? <Square size={18} fill="currentColor" /> : live.connecting ? <span className="spinner" /> : <Mic size={19} />}</button>
        <input id="smart-ai-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} onPaste={() => setNotice("")} placeholder="Ask anything — visuals optional" autoComplete="off" aria-label="Ask Smart AI" />
        <button type="submit" disabled={!prompt.trim() || live.busy} aria-label="Send prompt">{live.busy ? <span className="spinner" /> : <Send size={18} />}</button>
      </form>

      {notice && <div className="notice" role="status"><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}
    </main>
  );
}
