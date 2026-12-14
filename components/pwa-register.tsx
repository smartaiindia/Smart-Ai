"use client";

import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch((error: unknown) => {
        console.error("Smart AI service worker registration failed", error);
      });
    }
  }, []);
  return null;
}
