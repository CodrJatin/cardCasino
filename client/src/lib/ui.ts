import { useSyncExternalStore } from "react";

/** UI-only global state: which modal is open + transient toasts. */
export type ModalName = "ranks" | "settings" | "chips" | "open" | null;

export interface ConfirmOptions {
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface UIState {
  modal: ModalName;
  toast: { id: number; text: string } | null;
  confirm: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
}

let ui: UIState = { modal: null, toast: null, confirm: null };
const subs = new Set<() => void>();
const set = (p: Partial<UIState>) => {
  ui = { ...ui, ...p };
  subs.forEach((f) => f());
};

export function useUI<T>(sel: (s: UIState) => T): T {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => sel(ui),
  );
}

export const openModal = (m: ModalName) => set({ modal: m });

/** Styled replacement for window.confirm(). Resolves true when the player confirms. */
export function askConfirm(opts: ConfirmOptions): Promise<boolean> {
  ui.confirm?.resolve(false);
  return new Promise((resolve) => set({ confirm: { ...opts, resolve } }));
}
export function answerConfirm(ok: boolean) {
  const c = ui.confirm;
  if (!c) return;
  set({ confirm: null });
  c.resolve(ok);
}
export const closeModal = () => set({ modal: null });

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string) {
  clearTimeout(toastTimer);
  set({ toast: { id: Date.now(), text } });
  toastTimer = setTimeout(() => set({ toast: null }), 2600);
}

export async function copyText(text: string, done = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    // Fallback for insecure contexts
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast(done);
  }
}

export async function shareInvite(url: string, tableName: string) {
  if (navigator.share) {
    try {
      await navigator.share({ title: tableName, text: `Join my card table on cardCasino`, url });
      return;
    } catch {
      /* cancelled */
    }
  }
  copyText(url, "Invite link copied");
}
