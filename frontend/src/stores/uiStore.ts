import { create } from "../lib/zustandShim";
import { persist } from "../lib/zustandShim";

export type ThemeMode = "system" | "light" | "dark";
export type MotionPreference = "full" | "balanced" | "reduced" | "off";

interface UiState {
  mode: ThemeMode;
  sidebarExpanded: boolean;
  motionPreference: MotionPreference;
  currentAccountId: string | null;
  paletteOpen: boolean;
  setMode: (mode: ThemeMode) => void;
  setMotionPreference: (preference: MotionPreference) => void;
  toggleSidebar: () => void;
  setCurrentAccount: (id: string | null) => void;
  setPaletteOpen: (open: boolean) => void;
}

export const uiStore = create<UiState>()(
  persist(
    (set) => ({
      mode: "light",
      sidebarExpanded: true,
      motionPreference: "balanced",
      currentAccountId: null,
      paletteOpen: false,
      setMode: (mode) => set({ mode }),
      setMotionPreference: (motionPreference) => set({ motionPreference }),
      toggleSidebar: () => set((s) => ({ sidebarExpanded: !s.sidebarExpanded })),
      setCurrentAccount: (currentAccountId) => set({ currentAccountId }),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
    }),
    {
      name: "launcher-ui",
      partialize: (s) => ({
        mode: s.mode,
        motionPreference: s.motionPreference,
        sidebarExpanded: s.sidebarExpanded,
        currentAccountId: s.currentAccountId,
      }),
    },
  ),
);