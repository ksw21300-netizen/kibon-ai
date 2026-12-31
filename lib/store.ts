"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  DEFAULT_BASE_URL,
  DEFAULT_CHAT_MODEL,
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_SYSTEM,
  type Settings,
} from "./types";

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: DEFAULT_BASE_URL,
  apiKey: "ollama",
  model: DEFAULT_CHAT_MODEL,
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
    {
      name: "kibon-chat-settings",
      version: 2,
      // v2: switch the default chat model from the old auto-picked qwen3-vl:8b to qwen4-hermes.
      // (Images are bridged through qwen3-vl for text-only models on the server.)
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<Settings>;
        if (!state.model || state.model === "qwen3-vl:8b") {
          return { ...state, model: DEFAULT_CHAT_MODEL } as SettingsStore;
        }
        return state as SettingsStore;
      },
    },
  ),
);
