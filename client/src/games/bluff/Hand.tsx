import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { Card as CardCode } from "../../../../shared/cards";
import { Card } from "../../components/Card";
import { useMedia } from "../../lib/hooks";
import { layoutHand } from "./layout";

/** Same query as the short-screen block in styles/shell.css (phones on their side). */
export const SHORT_SCREEN = "(max-height: 560px) and (orientation: landscape)";

/** Stable keys for a hand that may hold duplicates (two decks): "Ks#0", "Ks#1". */
export function handKeys(cards: string[]): string[] {
  const seen = new Map<string, number>();
  return cards.map((c) => {
    const n = seen.get(c) ?? 0;
    seen.set(c, n + 1);
    return `${c}#${n}`;
  });
}

interface Props {
  cards: CardCode[];
  selected: Set<string>;
  onToggle: (key: string) => void;
  /** Nothing can be picked (game over, dealing). */
  locked: boolean;
  /** Viewport point the cards fly in from when a deal is being animated. */
  dealFrom: { x: number; y: number; key: number } | null;
  dim?: boolean;
}

export function Hand({ cards, selected, onToggle, locked, dealFrom, dim }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  const short = useMedia(SHORT_SCREEN);
  const tall = useMedia("(min-height: 940px) and (min-width: 1500px)");

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAvail(Math.floor(e.contentRect.width)));
    ro.observe(el);
    setAvail(Math.floor(el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const cw = short ? 46 : avail < 480 ? 54 : avail < 760 ? 64 : tall ? 88 : 76;
  const keys = useMemo(() => handKeys(cards), [cards.join()]);
  const ranks = useMemo(() => cards.map((c) => c[0]), [cards.join()]);
  const lay = useMemo(() => layoutHand(ranks, avail || 320, cw), [ranks, avail, cw]);

  /* New cards (picked up from the pile) drop in; a fresh deal flies in from the table. */
  const prevKeys = useRef<Set<string> | null>(null);
  const [incoming, setIncoming] = useState<Set<string>>(new Set());
  const [dealt, setDealt] = useState<{ key: number; vec: { x: number; y: number } } | null>(null);
  useLayoutEffect(() => {
    const prev = prevKeys.current;
    prevKeys.current = new Set(keys);
    if (!prev || dealFrom) return;
    const fresh = keys.filter((k) => !prev.has(k));
    if (fresh.length && fresh.length < keys.length) {
      setIncoming(new Set(fresh));
      const t = setTimeout(() => setIncoming(new Set()), 1400);
      return () => clearTimeout(t);
    }
  }, [keys.join()]);
  useLayoutEffect(() => {
    if (!dealFrom || !wrapRef.current) return;
    const r = wrapRef.current.getBoundingClientRect();
    setDealt({ key: dealFrom.key, vec: { x: dealFrom.x - r.left, y: dealFrom.y - r.top } });
    const t = setTimeout(() => setDealt(null), 2200);
    return () => clearTimeout(t);
  }, [dealFrom?.key]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    const els = [...(wrapRef.current?.querySelectorAll<HTMLElement>(".card[role=button]") ?? [])];
    if (!els.length) return;
    const i = els.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? els.length - 1 : i < 0 ? 0 : Math.max(0, Math.min(els.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)));
    els[next].focus();
    e.preventDefault();
  };

  let incomingIdx = 0;
  return (
    <div
      ref={wrapRef}
      className={"bf-hand" + (lay.scroll ? " scroll" : "") + (dim ? " dim" : "")}
      style={{ ["--card-w" as string]: cw + "px", height: lay.height } as CSSProperties}
      role="group"
      aria-label={`Your hand, ${cards.length} card${cards.length === 1 ? "" : "s"}${selected.size ? `, ${selected.size} picked` : ""}`}
      onKeyDown={onKey}
    >
      <div className="bf-hand-inner" style={{ width: lay.width, height: lay.height }}>
        {cards.map((c, i) => {
          const k = keys[i];
          const s = lay.slots[i];
          if (!s) return null;
          const isSel = selected.has(k);
          const inc = incoming.has(k);
          const style: Record<string, string | number> = { left: s.x, top: s.y, zIndex: i + 1 };
          let cls = "bf-slot";
          if (dealt) {
            cls += " dealing";
            style["--dx"] = `${dealt.vec.x - s.x - cw / 2}px`;
            style["--dy"] = `${dealt.vec.y - s.y - cw * 0.7}px`;
            style["--i"] = i;
          } else if (inc) {
            cls += " incoming";
            style["--i"] = incomingIdx++;
          }
          return (
            <div key={dealt ? `${dealt.key}-${k}` : k} className={cls} style={style as CSSProperties}>
              <Card
                code={c}
                selected={isSel}
                onClick={locked ? undefined : () => onToggle(k)}
                className={dim ? "dim" : undefined}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
