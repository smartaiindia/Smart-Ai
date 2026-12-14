"use client";

import { useCallback, useEffect, useState } from "react";

type PermissionEventConstructor = {
  requestPermission?: () => Promise<PermissionState>;
};

export function useDeviceSensors() {
  const [enabled, setEnabled] = useState(false);
  const [availability, setAvailability] = useState("Sensors off");
  const [readout, setReadout] = useState("");
  const [location, setLocation] = useState("");

  const toggle = useCallback(async () => {
    if (enabled) {
      setEnabled(false);
      setAvailability("Sensors off");
      setReadout("");
      return;
    }
    if (typeof window === "undefined" || !("DeviceMotionEvent" in window || "DeviceOrientationEvent" in window)) {
      setAvailability("Motion and orientation sensors are not available on this device.");
      return;
    }
    try {
      const motion = window.DeviceMotionEvent as unknown as PermissionEventConstructor | undefined;
      const orientation = window.DeviceOrientationEvent as unknown as PermissionEventConstructor | undefined;
      if (motion?.requestPermission && await motion.requestPermission() !== "granted") {
        setAvailability("Motion sensor permission was not granted.");
        return;
      }
      if (orientation?.requestPermission && await orientation.requestPermission() !== "granted") {
        setAvailability("Orientation sensor permission was not granted.");
        return;
      }
      setEnabled(true);
      setAvailability("Checking motion and orientation sensors…");
      setReadout("");
    } catch {
      setAvailability("Sensor permission is unavailable or was denied.");
    }
  }, [enabled]);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocation("Location is not available on this device.");
      return;
    }
    setLocation("Requesting location permission…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setLocation(`Location ${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)} (±${Math.round(coords.accuracy)}m)`),
      (error) => setLocation(error.code === error.PERMISSION_DENIED
        ? "Location permission was denied."
        : error.code === error.POSITION_UNAVAILABLE ? "Location is unavailable." : "Location request timed out."),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let gotMotion = false;
    let gotOrientation = false;
    const onOrientation = (event: DeviceOrientationEvent) => {
      if (event.alpha === null && event.beta === null && event.gamma === null) return;
      gotOrientation = true;
      const heading = event.alpha === null ? "unavailable" : `${Math.round(event.alpha)}°`;
      const tilt = event.beta === null ? "unavailable" : `${Math.round(event.beta)}°`;
      setReadout(`Heading ${heading} · tilt ${tilt}`);
      setAvailability("Orientation sensor available");
    };
    const onMotion = (event: DeviceMotionEvent) => {
      const acceleration = event.accelerationIncludingGravity;
      if (!acceleration || [acceleration.x, acceleration.y, acceleration.z].every((value) => value === null)) return;
      gotMotion = true;
      setReadout(`Motion ${Math.round(acceleration.x ?? 0)}, ${Math.round(acceleration.y ?? 0)}, ${Math.round(acceleration.z ?? 0)}`);
      setAvailability("Motion sensor available");
    };
    window.addEventListener("deviceorientation", onOrientation);
    window.addEventListener("devicemotion", onMotion);
    const timer = window.setTimeout(() => {
      if (!gotMotion && !gotOrientation) {
        setAvailability("No motion or orientation sensors detected. A gyroscope or magnetometer may not be present.");
        setReadout("");
      } else if (!gotOrientation) {
        setAvailability("Motion is available; orientation or magnetometer data is not.");
      } else if (!gotMotion) {
        setAvailability("Orientation is available; motion or gyroscope data is not.");
      }
    }, 2500);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("deviceorientation", onOrientation);
      window.removeEventListener("devicemotion", onMotion);
    };
  }, [enabled]);

  return { enabled, availability, readout, location, toggle, requestLocation };
}
