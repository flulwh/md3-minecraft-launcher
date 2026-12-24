import { create, persist } from "../lib/zustandShim";

export interface ToastItem {
  id: number;
  message: string;
  severity: "success" | "error" | "info" | "warning";
  at?: number;
}

interface ToastState {
  toasts: ToastItem[];
  history: ToastItem[];
  unread: number;
  push: (message: string, severity?: ToastItem["severity"]) => void;
  dismiss: (id: number) => void;
  markAllRead: () => void;
  clearHistory: () => void;
}

let nextId = 1;

export const toastStore = create<ToastState>()(
  persist(
    (set) => ({
      toasts: [],
      history: [],
      unread: 0,
      push: (message, severity = "info") =>
        set((s) => {
          const item = { id: nextId++, message, severity, at: Date.now() };
          return {
            toasts: [...s.toasts, item],
            history: [item, ...s.history].slice(0, 40),
            unread: s.unread + 1,
          };
        }),
      dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
      markAllRead: () => set({ unread: 0 }),
      clearHistory: () => set({ history: [], unread: 0 }),
    }),
    {
      name: "flu-notifications-v1",
      partialize: (state) => ({ history: state.history, unread: state.unread }),
    },
  ),
);

export const toast = {
  success: (m: string): void => toastStore.getState().push(m, "success"),
  error: (m: string): void => toastStore.getState().push(m, "error"),
  info: (m: string): void => toastStore.getState().push(m, "info"),
  warning: (m: string): void => toastStore.getState().push(m, "warning"),
};