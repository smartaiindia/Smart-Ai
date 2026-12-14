export type Mode = "truth" | "price" | "awareness" | "ask" | "build";
export type MemoryItem = {
  id: string;
  title: string;
  mode: string;
  summary: string;
  tag?: string | null;
  price?: string | null;
  created_at: string;
};
