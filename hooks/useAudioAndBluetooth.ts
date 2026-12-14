"use client";

import { useCallback, useEffect, useState } from "react";

type BluetoothDeviceLike = { name?: string | null };
type BluetoothNavigator = Navigator & {
  bluetooth?: { requestDevice: (options: { acceptAllDevices: boolean }) => Promise<BluetoothDeviceLike> };
};

export function useAudioAndBluetooth() {
  const [speakerOn, setSpeakerOn] = useState(true);
  const [audioStatus, setAudioStatus] = useState("Audio ready");
  const [bluetoothStatus, setBluetoothStatus] = useState("");
  const [projectorOn, setProjectorOn] = useState(false);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices.enumerateDevices().then((devices) => {
      const count = devices.filter((device) => device.kind === "audioinput").length;
      setAudioStatus(count ? `${count} microphone${count === 1 ? "" : "s"} available` : "No microphone detected; text input remains available");
    }).catch(() => setAudioStatus("Microphone status is unavailable"));
  }, []);

  const toggleSpeaker = useCallback(() => {
    setSpeakerOn((current) => {
      const next = !current;
      if (!next && "speechSynthesis" in window) window.speechSynthesis.cancel();
      return next;
    });
  }, []);

  const scanBluetooth = useCallback(async () => {
    if (!("bluetooth" in navigator) || !(navigator as BluetoothNavigator).bluetooth) {
      setBluetoothStatus("Web Bluetooth is not supported here. Pair audio in your device settings.");
      return;
    }
    try {
      setBluetoothStatus("Choose a nearby Bluetooth device…");
      const device = await (navigator as BluetoothNavigator).bluetooth!.requestDevice({ acceptAllDevices: true });
      setBluetoothStatus(`Selected ${device.name || "Bluetooth device"}. Complete pairing in browser or device settings.`);
    } catch (error) {
      setBluetoothStatus(error instanceof DOMException && error.name === "NotFoundError"
        ? "No Bluetooth device selected."
        : "Bluetooth access was cancelled or is unavailable. Pair from device settings.");
    }
  }, []);

  const toggleProjector = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setProjectorOn(false);
        return;
      }
      if (!document.documentElement.requestFullscreen) {
        setBluetoothStatus("Fullscreen projector view is not supported in this browser.");
        return;
      }
      await document.documentElement.requestFullscreen();
      setProjectorOn(true);
    } catch {
      setBluetoothStatus("Projector view was blocked. Use your device's Cast or Screen Mirroring settings.");
    }
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => setProjectorOn(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  return { speakerOn, setSpeakerOn, audioStatus, bluetoothStatus, projectorOn, toggleSpeaker, scanBluetooth, toggleProjector };
}
