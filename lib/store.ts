"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_BASE_URL, DEFAULT_EMBEDDING_MODEL, DEFAULT_SYSTEM, type Settings } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: DEFAULT_BASE_URL,
  apiKey: "ollama",
  model: "",
  system: DEFAULT_SYSTEM,
  temperature: 0.7,
  contextTokens: 8192,
  maxTokens: 2048,
  responseStyle: "default",
  theme: "system",
  keepAlive: "5m",
  toolsEnabled: true,
  ragEnabled: false,
  embeddingModel: DEFAULT_EMBEDDING_MODEL,
  compareModel: "",
  imageBackend: "filter",
  imageEndpoint: "http://localhost:8081/v1",
  imageModel: "image-edit",
};

type SettingsStore = Settings & {
  update: (patch: Partial<Settings>) => void;
  reset: () => void;
};

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) => set(patch),
      reset: () => set({ ...DEFAULT_SETTINGS }),
    }),
    { name: "kibon-chat-settings" },
  ),
);
