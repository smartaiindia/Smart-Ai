"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type CameraDevice = { deviceId: string; label: string };
export type VisualSource = "camera" | "screen";

export function useMultiCameraStream() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const externalImageRef = useRef<HTMLImageElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<"environment" | "user">("environment");
  const [cameraDeviceId, setCameraDeviceId] = useState("");
  const [cameraDevices, setCameraDevices] = useState<CameraDevice[]>([]);
  const [streamActive, setStreamActive] = useState(false);
  const [externalUrl, setExternalUrl] = useState("");
  const [externalConnected, setExternalConnected] = useState(false);
  const [externalKind, setExternalKind] = useState<"video" | "image" | null>(null);
  const [error, setError] = useState("");

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current.removeAttribute("src");
      videoRef.current.load();
    }
    if (externalImageRef.current) externalImageRef.current.removeAttribute("src");
    setExternalKind(null);
    setExternalConnected(false);
    setStreamActive(false);
  }, []);

  const attachStream = useCallback((stream: MediaStream) => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.removeAttribute("src");
      videoRef.current.srcObject = stream;
      videoRef.current.muted = true;
      void videoRef.current.play().catch(() => undefined);
    }
    setExternalConnected(false);
    setStreamActive(true);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    setCameraDevices(devices.filter((device) => device.kind === "videoinput").map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `Camera ${index + 1}`,
    })));
  }, []);

  const startCamera = useCallback(async (deviceId = cameraDeviceId, facing = camera) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is unavailable in this browser.");
      return false;
    }
    setError("");
    stop();
    try {
      const constraints: MediaTrackConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing } }),
      };
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "NotAllowedError") throw reason;
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      attachStream(stream);
      await refreshDevices();
      return true;
    } catch (reason) {
      setError(reason instanceof DOMException && reason.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in browser settings."
        : "No available camera could be started. You can connect an IP or external camera URL instead.");
      setStreamActive(false);
      return false;
    }
  }, [attachStream, camera, cameraDeviceId, refreshDevices, stop]);

  const selectCamera = useCallback((deviceId: string) => {
    setCameraDeviceId(deviceId);
    void startCamera(deviceId);
  }, [startCamera]);

  const switchCamera = useCallback(() => {
    const next = camera === "environment" ? "user" : "environment";
    setCamera(next);
    setCameraDeviceId("");
    void startCamera("", next);
  }, [camera, startCamera]);

  const startScreen = useCallback(async () => {
    stop();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError("Screen sharing is not supported here. Use a secure browser on HTTPS.");
      return false;
    }
    setError("");
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 10, max: 15 } },
        audio: false,
      });
      attachStream(stream);
      stream.getVideoTracks()[0]?.addEventListener("ended", stop, { once: true });
      return true;
    } catch (reason) {
      setError(reason instanceof DOMException && reason.name === "NotAllowedError"
        ? "Screen sharing was cancelled or blocked."
        : "Screen sharing could not be started.");
      return false;
    }
  }, [attachStream, stop]);

  const connectExternal = useCallback(async () => {
    const url = externalUrl.trim();
    if (!url) {
      setError("Enter an IP camera, ESP32, or external stream URL.");
      return false;
    }
    try {
      const parsed = new URL(url);
      if (!["http:", "https:", "blob:"].includes(parsed.protocol)) throw new Error();
    } catch {
      setError("Enter a valid http(s) camera stream URL.");
      return false;
    }
    stop();
    const video = videoRef.current;
    const image = externalImageRef.current;
    if (!video || !image) {
      setError("The camera preview is not ready yet.");
      return false;
    }
    video.removeAttribute("src");
    video.srcObject = null;
    image.removeAttribute("src");
    video.load();
    image.onload = null;
    image.onerror = null;
    try {
      video.src = url;
      video.muted = true;
      video.load();
      await video.play();
      setExternalKind("video");
      setExternalConnected(true);
      setStreamActive(true);
      setError("");
      return true;
    } catch {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("Camera image timed out.")), 8000);
        image.onload = () => {
          window.clearTimeout(timer);
          resolve();
        };
        image.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error("Camera image could not be loaded."));
        };
        image.src = url;
      });
      setExternalKind("image");
      setExternalConnected(true);
      setStreamActive(true);
      setError("");
      return true;
    } catch {
      image.removeAttribute("src");
      setExternalKind(null);
      setError("This camera URL could not be played. Check that the stream is reachable and browser-compatible (for example MJPEG, JPEG, or MP4).");
      setExternalConnected(false);
      setStreamActive(false);
      return false;
    }
  }, [externalUrl, stop]);

  const captureFrame = useCallback((): string | null => {
    const video = videoRef.current;
    const hasLiveTrack = streamRef.current?.getVideoTracks().some((track) => track.readyState === "live");
    const image = externalKind === "image" ? externalImageRef.current : null;
    const media = image ?? video;
    const width = image?.naturalWidth ?? video?.videoWidth ?? 0;
    const height = image?.naturalHeight ?? video?.videoHeight ?? 0;
    if (!media || (!hasLiveTrack && !externalConnected)
      || (image ? !image.complete || !width : !video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)) return null;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(width || 1280, 1280);
    canvas.height = Math.min(height || 720, 720);
    const context = canvas.getContext("2d");
    if (!context) return null;
    try {
      context.drawImage(media, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.72);
    } catch {
      setError("This camera stream blocks frame capture. You can still view it, or use a local camera.");
      return null;
    }
  }, [externalConnected, externalKind]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  return {
    videoRef, externalImageRef, camera, cameraDeviceId, cameraDevices, streamActive, externalUrl, externalConnected, externalKind, error,
    setExternalUrl, setFacing: setCamera, startCamera, startScreen, stop, switchCamera, selectCamera, connectExternal, captureFrame,
  };
}
