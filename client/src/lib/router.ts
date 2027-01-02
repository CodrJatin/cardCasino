import { useSyncExternalStore } from "react";

/** Minimal history router: "/", "/t/CODE" (the room) and "/t/CODE/2" (a table in it). */
const subs = new Set<() => void>();
window.addEventListener("popstate", () => subs.forEach((f) => f()));

export function navigate(path: string, replace = false) {
  if (path === location.pathname) return;
  if (replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  subs.forEach((f) => f());
  window.scrollTo(0, 0);
}

export function usePath() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => location.pathname,
  );
}

export type Route = { name: "home" } | { name: "cards" } | { name: "room"; code: string; tableNo: number | null };

export function parseRoute(path: string): Route {
  if (path === "/dev/cards") return { name: "cards" };
  const m = path.match(/^\/t\/([A-Za-z0-9]{4,8})(?:\/(\d{1,2}))?\/?$/);
  if (m) return { name: "room", code: m[1].toUpperCase(), tableNo: m[2] ? Number(m[2]) : null };
  return { name: "home" };
}

export const roomPath = (code: string, tableNo?: number | null) => `/t/${code}${tableNo ? `/${tableNo}` : ""}`;
export const inviteUrl = (code: string) => `${location.origin}/t/${code}`;
