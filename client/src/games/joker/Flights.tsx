import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Card } from "../../components/Card";

/** A point on screen (viewport px, card centre) plus the card width there. */
export interface Box {
  x: number;
  y: number;
  w: number;
  rot?: number;
}

export interface FlightSpec {
  /** Face shown (null = always a back). */
  code: string | null;
  from: Box;
  to: Box;
  delay?: number;
  dur?: number;
  /** "reveal": starts face down and turns up on the way; "hide": the other way round. */
  flip?: "reveal" | "hide";
  /** Lift at the middle of the trip, px (negative = dips). */
  arc?: number;
  /** Extra spin added on the way, degrees. */
  spin?: number;
  /** Fade out over the last part of the trip (for cards that land "inside" a seat). */
  fade?: boolean;
  cls?: string;
  onStart?: () => void;
  onLand?: () => void;
}

interface Live extends FlightSpec {
  id: number;
}

let nextId = 1;

/** Cards flying across the screen, drawn in a fixed layer above everything. */
export function useFlights() {
  const [list, setList] = useState<Live[]>([]);
  const fly = useCallback((f: FlightSpec) => {
    const id = nextId++;
    // A background tab doesn't run animations: skip straight to the end state.
    if (document.hidden) {
      setTimeout(() => {
        f.onStart?.();
        f.onLand?.();
      }, 0);
      return id;
    }
    setList((l) => [...l, { ...f, id }]);
    return id;
  }, []);
  const clear = useCallback(() => setList([]), []);
  const done = useCallback((id: number) => setList((l) => l.filter((x) => x.id !== id)), []);
  const layer: ReactNode = list.length
    ? createPortal(
        <div className="jk-flights" aria-hidden="true">
          {list.map((f) => (
            <Flyer key={f.id} f={f} onDone={done} />
          ))}
        </div>,
        document.body,
      )
    : null;
  return { layer, fly, clear };
}

function Flyer({ f, onDone }: { f: Live; onDone: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [down, setDown] = useState(f.flip === "reveal");
  const cb = useRef(f);
  cb.current = f;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { from, to, delay = 0, dur = 560, arc = 40, spin = 0 } = f;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const s = to.w / from.w;
    const r0 = from.rot ?? 0;
    const r1 = (to.rot ?? 0) + spin;
    const mid = (1 + s) / 2 + 0.08;
    const anim = el.animate(
      [
        { transform: `translate(0px, 0px) rotate(${r0}deg) scale(1)`, opacity: 1 },
        { transform: `translate(${dx / 2}px, ${dy / 2 - arc}px) rotate(${(r0 + r1) / 2}deg) scale(${mid})`, opacity: 1, offset: 0.5 },
        ...(f.fade ? [{ transform: `translate(${dx * 0.85}px, ${dy * 0.85}px) rotate(${r1}deg) scale(${s * 1.05})`, opacity: 1, offset: 0.8 }] : []),
        { transform: `translate(${dx}px, ${dy}px) rotate(${r1}deg) scale(${s})`, opacity: f.fade ? 0 : 1 },
      ],
      { duration: dur, delay, easing: "cubic-bezier(0.33, 0.8, 0.3, 1)", fill: "both" },
    );
    const timers: ReturnType<typeof setTimeout>[] = [];
    // Hidden until its turn to fly, so delayed cards don't sit visibly at the start.
    if (delay > 0) el.style.visibility = "hidden";
    timers.push(
      setTimeout(() => {
        el.style.visibility = "";
        cb.current.onStart?.();
      }, delay),
    );
    if (f.flip) timers.push(setTimeout(() => setDown(f.flip === "hide"), delay + dur * 0.22));
    let landed = false;
    const land = () => {
      if (landed) return;
      landed = true;
      cb.current.onLand?.();
      onDone(f.id);
    };
    anim.onfinish = land;
    // Safety net: if the animation never finishes (tab hidden mid-flight), land anyway.
    timers.push(setTimeout(land, delay + dur + 400));
    return () => {
      timers.forEach(clearTimeout);
      anim.onfinish = null;
      anim.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const st: CSSProperties = {
    left: f.from.x - f.from.w / 2,
    top: f.from.y - f.from.w * 0.7,
    ["--card-w" as string]: `${f.from.w}px`,
  };
  return (
    <div ref={ref} className={"jk-flyer " + (f.cls ?? "")} style={st}>
      <Card code={f.code} down={!!f.code && down} />
    </div>
  );
}

/** Centre of an element as a flight box. `w` = card width to use there. */
export function boxOf(el: Element | null | undefined, w?: number, rot = 0): Box | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: w ?? (el as HTMLElement).offsetWidth ?? r.width, rot };
}
