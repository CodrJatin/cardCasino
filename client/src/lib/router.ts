import { useSyncExternalStore } from "react";

/** Minimal history router: "/", "/create", "/t/CODE". */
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

export type Route = { name: "home" } | { name: "create" } | { name: "cards" } | { name: "table"; code: string };

export function parseRoute(path: string): Route {
  if (path === "/create") return { name: "create" };
  if (path === "/dev/cards") return { name: "cards" };
  const m = path.match(/^\/t\/([A-Za-z0-9]{4,8})\/?$/);
  if (m) return { name: "table", code: m[1].toUpperCase() };
  return { name: "home" };
}

export const inviteUrl = (code: string) => `${location.origin}/t/${code}`;
