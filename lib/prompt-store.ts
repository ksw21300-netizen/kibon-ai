"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type SavedPrompt = { id: string; title: string; text: string };

type PromptStore = {
  prompts: SavedPrompt[];
  add: (text: string) => void;
  remove: (id: string) => void;
};

export const usePrompts = create<PromptStore>()(
  persist(
    (set) => ({
      prompts: [],
      add: (text) =>
        set((state) => {
          const clean = text.trim();
          if (!clean) return state;
          const title = clean.replace(/\s+/g, " ").slice(0, 30);
          const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
          return { prompts: [{ id, title, text: clean }, ...state.prompts].slice(0, 50) };
        }),
      remove: (id) => set((state) => ({ prompts: state.prompts.filter((p) => p.id !== id) })),
    }),
    { name: "kibon-chat-prompts" },
  ),
);
