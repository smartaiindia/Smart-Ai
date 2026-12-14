"use client";

import { useCallback, useEffect, useState } from "react";
import type { MemoryItem, Mode } from "@/lib/client/types";

type NewMemory = Omit<MemoryItem, "id" | "created_at">;

function getProfileId() {
  const key = "smart-ai-profile-id";
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}

async function jsonPayload<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) throw new Error("Memory API returned an invalid response.");
  return response.json() as Promise<T>;
}

function readLocalItems(): MemoryItem[] {
  try {
    const data = localStorage.getItem("smart-ai-memory");
    const parsed: unknown = data ? JSON.parse(data) : [];
    return Array.isArray(parsed) ? parsed as MemoryItem[] : [];
  } catch {
    return [];
  }
}

export function useSavedMemory() {
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [query, setQuery] = useState("");
  const [cloudConfigured, setCloudConfigured] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async (search = "") => {
    try {
      const profileId = getProfileId();
      const params = new URLSearchParams({ profileId });
      if (search.trim()) params.set("q", search.trim());
      const response = await fetch(`/api/memory?${params}`, {
        cache: "no-store",
        headers: { "x-smart-ai-profile": profileId },
      });
      const payload = await jsonPayload<{ configured?: boolean; items?: MemoryItem[]; error?: string }>(response);
      if (!response.ok) throw new Error(payload.error ?? "Cloud memory is unavailable.");
      if (payload.configured) {
        setItems(payload.items ?? []);
        setCloudConfigured(true);
        return;
      }
    } catch {
      setCloudConfigured(false);
    }
    const local = readLocalItems();
    const term = search.trim().toLocaleLowerCase();
    setItems(term ? local.filter((item) => `${item.title} ${item.summary} ${item.tag ?? ""}`.toLocaleLowerCase().includes(term)) : local);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = useCallback(async (item: NewMemory) => {
    const localItem: MemoryItem = {
      ...item,
      id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}`,
      created_at: new Date().toISOString(),
    };
    const saveLocal = () => {
      const next = [localItem, ...readLocalItems()].slice(0, 100);
      localStorage.setItem("smart-ai-memory", JSON.stringify(next));
      setItems(next);
      setCloudConfigured(false);
    };

    try {
      const profileId = getProfileId();
      const response = await fetch("/api/memory", {
        method: "POST",
        headers: { "content-type": "application/json", "x-smart-ai-profile": profileId },
        body: JSON.stringify({ ...item, profileId }),
      });
      const payload = await jsonPayload<{ configured?: boolean; item?: MemoryItem; error?: string }>(response);
      if (!response.ok || !payload.configured) {
        saveLocal();
        setNotice("Cloud memory is unavailable; saved on this device.");
        return;
      }
      if (payload.item) setItems((current) => [payload.item!, ...current].slice(0, 100));
      void load(query);
      setNotice("Saved to Supabase memory.");
    } catch {
      try {
        saveLocal();
        setNotice("Cloud memory is unavailable; saved on this device.");
      } catch {
        setNotice("The answer could not be saved. Check browser storage permissions.");
      }
    }
  }, [load, query]);

  const search = useCallback(() => load(query), [load, query]);
  const setNoticeMessage = useCallback((message: string) => setNotice(message), []);

  return {
    items, query, cloudConfigured, notice, setQuery, setNotice: setNoticeMessage, load, search, save,
    loadItem: (item: MemoryItem) => ({
      title: item.title,
      text: item.summary,
      mode: (item.mode in { truth: true, price: true, awareness: true, ask: true, build: true } ? item.mode : "ask") as Mode,
    }),
  };
}
