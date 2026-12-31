"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ActiveSkill = { id: string; name: string };

type SkillStore = {
  selected: ActiveSkill[];
  toggle: (skill: ActiveSkill) => void;
  remove: (id: string) => void;
  clear: () => void;
};

export const useSkills = create<SkillStore>()(
  persist(
    (set) => ({
      selected: [],
      toggle: (skill) =>
        set((state) => {
          const exists = state.selected.some((s) => s.id === skill.id);
          if (exists) return { selected: state.selected.filter((s) => s.id !== skill.id) };
          return { selected: [...state.selected, skill].slice(0, 20) };
        }),
      remove: (id) => set((state) => ({ selected: state.selected.filter((s) => s.id !== id) })),
      clear: () => set({ selected: [] }),
    }),
    { name: "kibon-chat-skills" },
  ),
);
