import { useEffect, useState } from "react";

export function useMedia(query: string) {
  const [m, setM] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    on();
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return m;
}

/** Phone held upright: tall table, stacked dock. Landscape phones use the wide table with the short-screen rules. */
export const PHONE_PORTRAIT = "(max-width: 860px) and (orientation: portrait)";
export const usePortrait = () => useMedia(PHONE_PORTRAIT);

/** Re-render every `ms` while `active`. */
export function useTicker(active: boolean, ms = 250) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [active, ms]);
}
