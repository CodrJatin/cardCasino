/**
 * cardCasino deck artwork as standalone SVG documents (one per card face + the back).
 * Every document uses the same 200 x 280 canvas as the card (1 unit = --card-w / 200),
 * so pips, aces, courts and jokers share margins, stroke weights and colours.
 * They are turned into data: URIs once (see sheet.ts) and drawn as CSS backgrounds,
 * so 60 cards on screen cost 60 cheap image layers rather than thousands of DOM nodes.
 */
import type { Rank, Suit } from "../../../../shared/cards";
import { STAR_PATH, SUIT_PATH } from "./suits";

export const INK = "#1c1f27";
export const RED = "#b8382f";
const INK_LINE = "#1c1f27";
const RED_LINE = "#86271f";
const GOLD = "#c99b4f";
const GOLD_LINE = "#8f6a2c";
const PAPER = "#f8f2e7";
const PANEL = "#f1e6d1";

const W = 200;
const H = 280;
const CX = 100;
const CY = 140;

const isRedSuit = (s: Suit) => s === "h" || s === "d";
const tone = (s: Suit) => (isRedSuit(s) ? { c: RED, d: RED_LINE } : { c: INK, d: INK_LINE });

const doc = (body: string, defs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">` +
  (defs ? `<defs>${defs}</defs>` : "") +
  body +
  `</svg>`;

const n = (v: number) => +v.toFixed(2);

/** Place the 100x100 shape `#id` centred on (x, y) at `size`, optionally turned 180°. */
const place = (id: string, x: number, y: number, size: number, flip = false, attrs = "") => {
  const k = size / 100;
  const t = flip
    ? `translate(${n(x + size / 2)} ${n(y + size / 2)}) rotate(180) scale(${n(k)})`
    : `translate(${n(x - size / 2)} ${n(y - size / 2)}) scale(${n(k)})`;
  return `<use href="#${id}" transform="${t}"${attrs ? " " + attrs : ""}/>`;
};

/* ------------------------------------------------------------------ pips */

const L = 64;
const R = 136;
const TOP = 56;
const BOT = 224;
const ROW4 = [TOP, TOP + (BOT - TOP) / 3, TOP + (2 * (BOT - TOP)) / 3, BOT];
const PIP = 37;

/** Traditional pip positions. Pips below the centre line are drawn upside down. */
const LAYOUT: Record<string, [number, number][]> = {
  "2": [[CX, TOP], [CX, BOT]],
  "3": [[CX, TOP], [CX, CY], [CX, BOT]],
  "4": [[L, TOP], [R, TOP], [L, BOT], [R, BOT]],
  "5": [[L, TOP], [R, TOP], [CX, CY], [L, BOT], [R, BOT]],
  "6": [[L, TOP], [R, TOP], [L, CY], [R, CY], [L, BOT], [R, BOT]],
  "7": [[L, TOP], [R, TOP], [CX, (TOP + CY) / 2], [L, CY], [R, CY], [L, BOT], [R, BOT]],
  "8": [[L, TOP], [R, TOP], [CX, (TOP + CY) / 2], [L, CY], [R, CY], [CX, (CY + BOT) / 2], [L, BOT], [R, BOT]],
  "9": [...ROW4.flatMap((y) => [[L, y], [R, y]] as [number, number][]), [CX, CY]],
  T: [
    ...ROW4.flatMap((y) => [[L, y], [R, y]] as [number, number][]),
    [CX, (ROW4[0] + ROW4[1]) / 2],
    [CX, (ROW4[2] + ROW4[3]) / 2],
  ],
};

export function pipSvg(rank: Rank, suit: Suit) {
  const { c } = tone(suit);
  const pips = LAYOUT[rank].map(([x, y]) => place("p", x, y, PIP, y > CY + 1)).join("");
  return doc(`<g fill="${c}">${pips}</g>`, `<path id="p" d="${SUIT_PATH[suit]}"/>`);
}

/* ------------------------------------------------------------------ aces */

function ring(r: number, w: number, color: string, extra = "") {
  return `<circle cx="${CX}" cy="${CY}" r="${r}" fill="none" stroke="${color}" stroke-width="${w}" ${extra}/>`;
}

/** Small lozenge ornament centred at (x, y). */
const lozenge = (x: number, y: number, s: number, fill: string) =>
  `<path d="M${x} ${y - s}L${x + s * 0.62} ${y}L${x} ${y + s}L${x - s * 0.62} ${y}Z" fill="${fill}"/>`;

export function aceSvg(suit: Suit) {
  const { c, d } = tone(suit);
  const big = suit === "s";
  const r = big ? 66 : 54;
  // fine sunburst between two gold rings
  const rays: string[] = [];
  const count = big ? 48 : 36;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r1 = r + 4;
    const r2 = r + (i % 2 ? 8 : 11);
    rays.push(
      `M${n(CX + Math.cos(a) * r1)} ${n(CY + Math.sin(a) * r1)}L${n(CX + Math.cos(a) * r2)} ${n(CY + Math.sin(a) * r2)}`,
    );
  }
  const orn = [
    lozenge(CX, CY - r - 20, 5, GOLD),
    lozenge(CX, CY + r + 20, 5, GOLD),
    lozenge(CX - r - 20, CY, 5, GOLD),
    lozenge(CX + r + 20, CY, 5, GOLD),
  ].join("");
  const size = big ? 104 : 70;
  let centre = `<g fill="${c}">${place("p", CX, CY + (big ? 2 : 0), size)}</g>`;
  const inner = size * (big ? 0.78 : 0.62);
  centre += `<g fill="none" stroke="${GOLD}" stroke-width="${n(1.4 / (inner / 100))}">${place("p", CX, CY + (big ? 1 : 0), inner)}</g>`;
  if (big) centre += lozenge(CX, CY + 4, 8, GOLD) + `<circle cx="${CX}" cy="${CY + 4}" r="2.2" fill="${c}"/>`;
  return doc(
    ring(r, 1.4, GOLD) +
      ring(r + 4, 0.6, GOLD) +
      `<path d="${rays.join("")}" stroke="${GOLD}" stroke-width="0.8" stroke-linecap="round"/>` +
      ring(r - 4, 0.6, d, 'stroke-opacity="0.35"') +
      orn +
      centre,
    `<path id="p" d="${SUIT_PATH[suit]}"/>`,
  );
}

/* ------------------------------------------------------------------ courts & jokers */

/** Court/joker frame: x 44..156, y 22..258. */
const PX = 44;
const PY = 22;
const PW = 112;
const PH = 236;

/** Fabric pattern for the robe's front panel (suit colour on paper); the joker gets harlequin diamonds. */
function robePattern(suit: Suit | "x", c: string) {
  const g = `stroke="${c}" stroke-width="0.9" fill="none" stroke-opacity="0.8"`;
  switch (suit) {
    case "s":
      return `<pattern id="rp" width="8" height="6" patternUnits="userSpaceOnUse" patternTransform="translate(100 0)"><path d="M0 4.6L4 1.4L8 4.6" ${g}/></pattern>`;
    case "h":
      return `<pattern id="rp" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="translate(100 0)"><circle cx="3.5" cy="3.5" r="1.15" fill="${c}"/><circle cx="0" cy="0" r=".55" fill="${c}"/><circle cx="7" cy="7" r=".55" fill="${c}"/><circle cx="0" cy="7" r=".55" fill="${c}"/><circle cx="7" cy="0" r=".55" fill="${c}"/></pattern>`;
    case "d":
      return `<pattern id="rp" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="translate(100 0)"><path d="M0 0L8 8M8 0L0 8" ${g}/><circle cx="4" cy="4" r=".9" fill="${c}"/></pattern>`;
    case "c":
      return `<pattern id="rp" width="6" height="8" patternUnits="userSpaceOnUse" patternTransform="translate(100 0)"><path d="M3 0V8" ${g}/><circle cx="0" cy="4" r=".9" fill="${c}"/><circle cx="6" cy="4" r=".9" fill="${c}"/></pattern>`;
    default:
      return `<pattern id="rp" width="12" height="16" patternUnits="userSpaceOnUse" patternTransform="translate(100 0)"><rect width="12" height="16" fill="${c}"/><path d="M6 0L12 8L6 16L0 8Z" fill="${GOLD}"/></pattern>`;
  }
}

type Tone = { c: string; d: string; suit: Suit | "x" };

/** Stroke widths are given in final card units; inside a scaled group, `k` compensates. */
let k = 1;
const sw = (w: number) => `stroke-width="${n(w / k)}"`;
/** Draw `fn` scaled by `s` about (cx, cy) while keeping stroke weights consistent. */
function scaled(s: number, from: [number, number], to: [number, number], fn: () => string) {
  const prev = k;
  k = prev * s;
  const out = fn();
  k = prev;
  return `<g transform="translate(${to[0]} ${to[1]}) scale(${s}) translate(${-from[0]} ${-from[1]})">${out}</g>`;
}

/** Heads are drawn around a neck point (100, 98) and enlarged into place. */
const HEAD_S = 1.2;
const head = (fn: () => string) => scaled(HEAD_S, [100, 98], [100, 105], fn);

/* -- shared figure parts (upper half; the centre line is y = 140) -- */

const ROBE = "M51 141V127C51 117 57 111.5 69 108L91 101.5H109L131 108C143 111.5 149 117 149 127V141Z";
const FRONT = "M84 141V110L92 104.5H108L116 110V141Z";

const robe = ({ c, d }: Tone, front = true) =>
  `<path d="${ROBE}" fill="${c}" stroke="${d}" ${sw(1.4)}/>` +
  // sleeve seams
  `<path d="M66.5 108.5C70 116 71.5 128 71.5 141M133.5 108.5C130 116 128.5 128 128.5 141" fill="none" stroke="${GOLD}" ${sw(1.3)}/>` +
  (front
    ? `<path d="${FRONT}" fill="${PAPER}"/><path d="${FRONT}" fill="url(#rp)"/>` +
      `<path d="${FRONT}" fill="none" stroke="${GOLD}" ${sw(2.4)} stroke-linejoin="round"/>`
    : `<path d="${ROBE}" fill="url(#rp)"/>`);

const neck = (d: string) => `<path d="M94.5 88V101H105.5V88Z" fill="${PAPER}" stroke="${d}" ${sw(1.2)}/>`;
const faceShape = (d: string, cy = 77, rx = 11.5, ry = 14) =>
  `<ellipse cx="${CX}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${PAPER}" stroke="${d}" ${sw(1.3)}/>`;

const features = (d: string, y = 76, opts: { lash?: boolean; mouth?: string } = {}) =>
  `<g fill="none" stroke="${d}" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="M92.8 ${y}Q95.6 ${y - 2.2} 98.4 ${y}M101.6 ${y}Q104.4 ${y - 2.2} 107.2 ${y}" ${sw(1)}/>` +
  `<path d="M92.2 ${y - 3.8}Q95.5 ${y - 5.8} 98.6 ${y - 4.4}M101.4 ${y - 4.4}Q104.5 ${y - 5.8} 107.8 ${y - 3.8}" ${sw(0.9)}/>` +
  (opts.lash ? `<path d="M92.8 ${y}L91.2 ${y - 1.2}M107.2 ${y}L108.8 ${y - 1.2}" ${sw(0.8)}/>` : "") +
  `<path d="M100 ${y - 1.4}L98.5 ${y + 6.6}Q100 ${y + 7.8} 101.5 ${y + 6.6}" ${sw(0.85)}/>` +
  (opts.mouth ?? "") +
  `</g>` +
  `<circle cx="95.6" cy="${y + 0.3}" r="1.05" fill="${d}"/><circle cx="104.4" cy="${y + 0.3}" r="1.05" fill="${d}"/>`;

/** Knock-out outline so same-colour shapes stay separate (two-colour print trick). */
const ko = (w = 1.6) => `stroke="${PAPER}" ${sw(w)} paint-order="stroke"`;

const KING = (t: Tone) => {
  const { c, d } = t;
  return (
    robe(t) +
    // ermine cape over the shoulders
    `<path d="M58 118C64 109 77 105 88 103.5L100 113L112 103.5C123 105 136 109 142 118C130 115.5 114 117.5 100 124C86 117.5 70 115.5 58 118Z" fill="${PAPER}" stroke="${d}" ${sw(1.3)} stroke-linejoin="round"/>` +
    `<g fill="${d}">${[70, 84, 116, 130].map((x, i) => `<path d="M${x} ${i % 3 ? 112.5 : 113.5}l2 4.6-2-1.4-2 1.4z"/>`).join("")}</g>` +
    // sword (right), held in front
    `<path d="M126 121V50L129 42L132 50V121Z" fill="${PAPER}" stroke="${d}" ${sw(1.2)} stroke-linejoin="round"/>` +
    `<path d="M129 53V117" stroke="${d}" ${sw(0.7)}/>` +
    `<path d="M120 120H138" stroke="${GOLD_LINE}" ${sw(4.8)} stroke-linecap="round"/>` +
    `<path d="M120 120H138" stroke="${GOLD}" ${sw(3)} stroke-linecap="round"/>` +
    `<path d="M129 123V130.5" stroke="${d}" ${sw(3.2)} stroke-linecap="round"/>` +
    `<circle cx="129" cy="132.5" r="2.4" fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(0.7)}/>` +
    head(
      () =>
        neck(d) +
        `<path d="M87.6 65C85.4 72 86 81 89.4 87L91.5 75Z M112.4 65C114.6 72 114 81 110.6 87L108.5 75Z" fill="${c}" stroke="${d}" ${sw(1)}/>` +
        faceShape(d) +
        features(d, 75) +
        // beard + moustache
        `<path d="M88.6 78.5C88.6 92 94 101.5 100 103.5C106 101.5 111.4 92 111.4 78.5C109 85.5 105 88 100 88C95 88 91 85.5 88.6 78.5Z" fill="${c}" stroke="${d}" ${sw(1)}/>` +
        `<path d="M92.5 86C95.5 82.9 98.5 83.3 100 85.1C101.5 83.3 104.5 82.9 107.5 86C104.6 85.9 102.2 86.9 100 86.9C97.8 86.9 95.4 85.9 92.5 86Z" fill="${c}" ${ko(1.1)}/>` +
        `<path d="M97.6 90Q100 91.1 102.4 90" fill="none" stroke="${GOLD}" ${sw(1.1)} stroke-linecap="round"/>` +
        `<path d="M95 94.5Q100 98.5 105 94.5M97 98.6Q100 101 103 98.6" fill="none" stroke="${GOLD}" ${sw(0.6)}/>` +
        // crown
        `<path d="M86.5 64L85 45L93.4 53L100 40L106.6 53L115 45L113.5 64Z" fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(1.1)} stroke-linejoin="round"/>` +
        `<path d="M86 58.5H114V64.5H86Z" fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(1.1)}/>` +
        `<g fill="${c}" stroke="${GOLD_LINE}" ${sw(0.6)}><circle cx="85" cy="44.5" r="2.3"/><circle cx="100" cy="39" r="2.7"/><circle cx="115" cy="44.5" r="2.3"/></g>` +
        lozenge(100, 61.5, 2.5, c) +
        `<g fill="${c}"><circle cx="91" cy="61.5" r="1.05"/><circle cx="109" cy="61.5" r="1.05"/></g>`,
    )
  );
};

const QUEEN = (t: Tone) => {
  const { c, d } = t;
  return (
    robe(t) +
    // lace collar
    `<path d="M72 112C82 106 91 112 100 118C109 112 118 106 128 112" fill="none" stroke="${GOLD}" ${sw(2.6)} stroke-linecap="round"/>` +
    `<g fill="${GOLD}">${[77, 86, 114, 123].map((x) => `<circle cx="${x}" cy="${x < 100 ? 112 + (x - 77) * 0.06 : 112 + (123 - x) * 0.06}" r="1.2"/>`).join("")}</g>` +
    // flower (right): gold stem + leaves, the suit as the bloom
    `<path d="M130 130C131.5 114 133 98 132 74" fill="none" stroke="${GOLD}" ${sw(2)} stroke-linecap="round"/>` +
    `<path d="M131.6 104C138 100 141.5 94 142 89.5C135.8 91.5 132.2 97 131.6 104Z M132.4 90C126.2 87 124 81.6 124 77.8C129.4 80 132 84.4 132.4 90Z" fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(0.8)}/>` +
    `<g fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(1.2 / 0.19)}>${place("p", 132, 66, 19)}</g>` +
    head(
      () =>
        // hair (behind)
        `<path d="M100 54C85 54 81 66 83.5 80C85.5 92 81.5 100 76 104.5C84 107 89.5 104 92 99H108C110.5 104 116 107 124 104.5C118.5 100 114.5 92 116.5 80C119 66 115 54 100 54Z" fill="${c}" ${ko(2.2)} stroke-linejoin="round"/>` +
        neck(d) +
        `<path d="M93.5 99.5Q100 106 106.5 99.5" fill="none" stroke="${GOLD_LINE}" ${sw(1.2)}/>` +
        lozenge(100, 104.5, 2.3, GOLD) +
        faceShape(d, 77, 11, 13.5) +
        `<path d="M88.6 74C88.6 64 95 61.5 100 61.5C105 61.5 111.4 64 111.4 74C108 68.5 104 67 100 67C96 67 92 68.5 88.6 74Z" fill="${c}"/>` +
        features(d, 77, {
          lash: true,
          mouth: `<path d="M96.8 87.2Q100 85.8 103.2 87.2Q100 90 96.8 87.2Z" fill="${c}" ${sw(0.5)}/>`,
        }) +
        // tiara
        `<path d="M88.5 62L88 53L93.5 57.5L100 47L106.5 57.5L112 53L111.5 62Z" fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(1)} stroke-linejoin="round"/>` +
        `<path d="M88 59.5Q100 63 112 59.5" fill="none" stroke="${GOLD_LINE}" ${sw(0.8)}/>` +
        `<g fill="${c}"><circle cx="100" cy="46.5" r="2"/><circle cx="88" cy="52.5" r="1.35"/><circle cx="112" cy="52.5" r="1.35"/></g>`,
    )
  );
};

const JACK = (t: Tone) => {
  const { c, d } = t;
  return (
    robe(t) +
    // collar + buttons
    `<path d="M84 105L100 117.5L116 105" fill="none" stroke="${GOLD_LINE}" ${sw(4.4)} stroke-linejoin="round"/>` +
    `<path d="M84 105L100 117.5L116 105" fill="none" stroke="${GOLD}" ${sw(2.8)} stroke-linejoin="round"/>` +
    `<g fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(0.6)}><circle cx="100" cy="125" r="1.9"/><circle cx="100" cy="133" r="1.9"/></g>` +
    // staff (left) topped with the suit
    `<path d="M68 132V56" stroke="${GOLD_LINE}" ${sw(4)} stroke-linecap="round"/>` +
    `<path d="M68 132V56" stroke="${GOLD}" ${sw(2.3)} stroke-linecap="round"/>` +
    `<path d="M62.5 58.5H73.5" stroke="${GOLD_LINE}" ${sw(1.8)} stroke-linecap="round"/>` +
    `<g fill="${c}" stroke="${GOLD}" ${sw(1.5 / 0.18)} paint-order="stroke">${place("p", 68, 46, 18)}</g>` +
    head(
      () =>
        `<path d="M100 58C86.5 58 84.6 68 85.4 80C86 88 87.6 92.5 90 95H110C112.4 92.5 114 88 114.6 80C115.4 68 113.5 58 100 58Z" fill="${c}" stroke="${d}" ${sw(1.2)}/>` +
        neck(d) +
        faceShape(d, 77.5, 11, 13.5) +
        `<path d="M88.8 74C89.6 67 95 64.4 100 64.4C105 64.4 110.4 67 111.2 74C107 70 103 69.4 100 69.4C97 69.4 93 70 88.8 74Z" fill="${c}"/>` +
        features(d, 77.5, { mouth: `<path d="M97 88Q100 89.8 103 88" ${sw(1)}/>` }) +
        // feather, beret, band
        `<path d="M110.5 55C118 50 124 44 127 36C121.5 41 115.5 45.5 107.5 49.5Z" fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(0.9)} stroke-linejoin="round"/>` +
        `<path d="M110.5 52.5L124.5 40" stroke="${GOLD_LINE}" ${sw(0.6)}/>` +
        `<path d="M82.5 65C80 55 90 49 101 49C113 49 123 54 120.5 63.5C108 66.6 94 66.8 82.5 65Z" fill="${c}" ${ko(1.8)}/>` +
        `<path d="M83.4 63.4C95 65.6 108 65.6 120.6 62.4" fill="none" stroke="${GOLD}" ${sw(2.2)} stroke-linecap="round"/>`,
    )
  );
};

const JESTER = (t: Tone) => {
  const { c, d } = t;
  return (
    robe(t, false) +
    `<path d="${ROBE}" fill="none" stroke="${d}" ${sw(1.4)}/>` +
    head(
      () =>
        neck(d) +
        // ruff
        `<path d="M78 103.5L83 97L88 103.5L94 97L100 103.5L106 97L112 103.5L117 97L122 103.5C115 108.5 107 110 100 110C93 110 85 108.5 78 103.5Z" fill="${PAPER}" stroke="${d}" ${sw(1.1)} stroke-linejoin="round"/>` +
        `<g fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(0.5)}><circle cx="83" cy="97" r="1.7"/><circle cx="94" cy="97" r="1.7"/><circle cx="106" cy="97" r="1.7"/><circle cx="117" cy="97" r="1.7"/></g>` +
        faceShape(d, 79, 11, 13) +
        features(d, 78, { mouth: `<path d="M93.8 86Q100 93 106.2 86" ${sw(1.1)}/>` }) +
        `<circle cx="91.8" cy="84.6" r="2.1" fill="${c}" fill-opacity=".22"/><circle cx="108.2" cy="84.6" r="2.1" fill="${c}" fill-opacity=".22"/>` +
        // three-pronged cap with bells
        `<path d="M86 68C81 58 72 51.5 62 51C69.5 55.5 74 62 77 71Z" fill="${c}" stroke="${d}" ${sw(1.1)} stroke-linejoin="round"/>` +
        `<path d="M114 68C119 58 128 51.5 138 51C130.5 55.5 126 62 123 71Z" fill="${c}" stroke="${d}" ${sw(1.1)} stroke-linejoin="round"/>` +
        `<path d="M86.5 67C88 53 94 44 100 35C106 44 112 53 113.5 67Z" fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(1.1)} stroke-linejoin="round"/>` +
        `<path d="M77 72C84.5 64.5 92 62 100 62C108 62 115.5 64.5 123 72C115.5 69.5 108 68.5 100 68.5C92 68.5 84.5 69.5 77 72Z" fill="${c}" stroke="${d}" ${sw(1.1)}/>` +
        `<g fill="${GOLD}" stroke="${GOLD_LINE}" ${sw(0.8)}><circle cx="61.5" cy="51" r="3.1"/><circle cx="100" cy="34" r="3.1"/><circle cx="138.5" cy="51" r="3.1"/></g>` +
        `<g fill="${d}"><circle cx="61.5" cy="52.1" r=".8"/><circle cx="100" cy="35.1" r=".8"/><circle cx="138.5" cy="52.1" r=".8"/></g>`,
    )
  );
};

/** Sunburst halo behind every court head: the same motif as the aces' medallion. */
function halo() {
  const hx = 100;
  const hy = 80;
  let rays = "";
  for (let i = 0; i <= 26; i++) {
    const a = Math.PI + (i / 26) * Math.PI;
    const r1 = 31;
    const r2 = i % 2 ? 36 : 39;
    rays += `M${n(hx + Math.cos(a) * r1)} ${n(hy + Math.sin(a) * r1)}L${n(hx + Math.cos(a) * r2)} ${n(hy + Math.sin(a) * r2)}`;
  }
  return (
    `<circle cx="${hx}" cy="${hy}" r="28" fill="none" stroke="${GOLD}" ${sw(0.9)}/>` +
    `<path d="${rays}" stroke="${GOLD}" ${sw(0.7)} stroke-linecap="round"/>`
  );
}

function framed(half: string, c: string, d: string, suit: Suit | "x", corner: string) {
  k = 1;
  const defs =
    (suit === "x" ? `<path id="p" d="${STAR_PATH}"/>` : `<path id="p" d="${SUIT_PATH[suit]}"/>`) +
    robePattern(suit, c) +
    `<clipPath id="hc"><rect x="${PX}" y="${PY}" width="${PW}" height="${CY - PY}"/></clipPath>` +
    `<g id="half" clip-path="url(#hc)">${halo()}${corner}${half}</g>`;
  const frame =
    `<rect x="${PX}" y="${PY}" width="${PW}" height="${PH}" rx="5" fill="${PANEL}"/>` +
    `<use href="#half"/><use href="#half" transform="rotate(180 ${CX} ${CY})"/>` +
    // centre band
    `<path d="M${PX} ${CY}H${PX + PW}" stroke="${GOLD}" ${sw(5)}/>` +
    `<path d="M${PX} ${CY - 2.5}H${PX + PW}M${PX} ${CY + 2.5}H${PX + PW}" stroke="${GOLD_LINE}" ${sw(0.7)}/>` +
    `<path d="M${CX} ${CY - 6}L${CX + 4} ${CY}L${CX} ${CY + 6}L${CX - 4} ${CY}Z" fill="${PAPER}" stroke="${GOLD_LINE}" ${sw(0.9)}/>` +
    `<circle cx="${CX}" cy="${CY}" r="1.5" fill="${c}"/>` +
    // frame: gold rule + fine inner line in suit colour
    `<rect x="${PX}" y="${PY}" width="${PW}" height="${PH}" rx="5" fill="none" stroke="${GOLD}" ${sw(1.8)}/>` +
    `<rect x="${PX + 3.5}" y="${PY + 3.5}" width="${PW - 7}" height="${PH - 7}" rx="3" fill="none" stroke="${d}" stroke-opacity=".4" ${sw(0.6)}/>`;
  return doc(frame, defs);
}

export function courtSvg(rank: "J" | "Q" | "K", suit: Suit) {
  const { c, d } = tone(suit);
  const t: Tone = { c, d, suit };
  const draw = rank === "K" ? KING : rank === "Q" ? QUEEN : JACK;
  // suit mark in the panel's upper corner, opposite the attribute
  const corner = `<g fill="${c}">${place("p", rank === "J" ? 142 : 58, 36, 14)}</g>`;
  return framed(draw(t), c, d, suit, corner);
}

export function jokerSvg(red: boolean) {
  const c = red ? RED : INK;
  const d = red ? RED_LINE : INK_LINE;
  return framed(JESTER({ c, d, suit: "x" }), c, d, "x", "");
}

/* ------------------------------------------------------------------ compact (small sizes) */

/** One large suit for tiny cards (bottom-right of the face). */
export function bigSuitSvg(suit: Suit | "xr" | "xb") {
  const fill = suit === "xr" ? RED : suit === "xb" ? INK : tone(suit).c;
  const d = suit === "xr" || suit === "xb" ? STAR_PATH : SUIT_PATH[suit];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}" fill="${fill}"/></svg>`;
}

/* ------------------------------------------------------------------ back */

const B_DARK = "#3e0f17";
const B_MID = "#5f1824";
const B_HI = "#7a2431";
const B_GOLD = "#d6a95c";

export function backSvg(small = false) {
  if (small) {
    // bold, low-detail version for cards under ~52px wide
    return doc(
      `<rect width="${W}" height="${H}" fill="url(#bg)"/>` +
        `<rect x="22" y="22" width="156" height="236" rx="10" fill="url(#lat)"/>` +
        `<rect x="14" y="14" width="172" height="252" rx="14" fill="none" stroke="${B_GOLD}" ${sw(7)}/>` +
        `<path d="M100 92L134 140L100 188L66 140Z" fill="${B_DARK}" stroke="${B_GOLD}" ${sw(7)} stroke-linejoin="round"/>` +
        `<path d="M100 120L112 140L100 160L88 140Z" fill="${B_GOLD}"/>`,
      `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${B_HI}"/><stop offset=".55" stop-color="${B_MID}"/><stop offset="1" stop-color="${B_DARK}"/></linearGradient>` +
        `<pattern id="lat" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="translate(100 140) rotate(45)"><path d="M0 0H40M0 0V40" stroke="${B_GOLD}" stroke-opacity=".28" ${sw(4)}/></pattern>`,
    );
  }
  const petals: string[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * 45 * Math.PI) / 180;
    const x = CX + Math.sin(a) * 31;
    const y = CY - Math.cos(a) * 31;
    petals.push(`<path transform="translate(${n(x)} ${n(y)}) rotate(${i * 45})" d="M0 -7C3 -3 3 3 0 7C-3 3 -3 -3 0 -7Z"/>`);
  }
  const corners = [
    [24, 24, 0],
    [176, 24, 90],
    [176, 256, 180],
    [24, 256, 270],
  ]
    .map(
      ([x, y, r]) =>
        `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M2 2H22M2 2V22" fill="none" stroke="${B_GOLD}" ${sw(1.4)}/><path d="M8 8L14 8L8 14Z" fill="${B_GOLD}"/></g>`,
    )
    .join("");
  // the cardCasino mark: a spade-flame, as in the app logo
  const mark =
    "M100 112C108 125 124 132 124 147C124 156 117 162 109 162C105 162 101.5 160.5 99.4 157.6C100 162 101.8 165.5 106 168H94C98.2 165.5 100 162 100.6 157.6C98.5 160.5 95 162 91 162C83 162 76 156 76 147C76 132 92 125 100 112Z";
  return doc(
    `<rect width="${W}" height="${H}" fill="url(#bg)"/>` +
      `<rect x="16" y="16" width="168" height="248" rx="8" fill="url(#lat)"/>` +
      `<rect x="16" y="16" width="168" height="248" rx="8" fill="url(#vig)"/>` +
      `<rect x="9" y="9" width="182" height="262" rx="12" fill="none" stroke="${B_GOLD}" ${sw(2)}/>` +
      `<rect x="16" y="16" width="168" height="248" rx="8" fill="none" stroke="${B_GOLD}" stroke-opacity=".7" ${sw(0.9)}/>` +
      corners +
      // medallion
      `<circle cx="${CX}" cy="${CY}" r="46" fill="${B_DARK}" fill-opacity=".85"/>` +
      `<circle cx="${CX}" cy="${CY}" r="46" fill="none" stroke="${B_GOLD}" ${sw(1.6)}/>` +
      `<circle cx="${CX}" cy="${CY}" r="41" fill="none" stroke="${B_GOLD}" stroke-opacity=".6" ${sw(0.7)} stroke-dasharray="1.2 3"/>` +
      `<g fill="${B_GOLD}">${petals.join("")}</g>` +
      `<circle cx="${CX}" cy="${CY}" r="22" fill="none" stroke="${B_GOLD}" stroke-opacity=".7" ${sw(0.8)}/>` +
      `<path d="${mark}" transform="translate(100 140) scale(.62) translate(-100 -140)" fill="${B_GOLD}"/>` +
      lozenge(CX, CY - 64, 5, B_GOLD) +
      lozenge(CX, CY + 64, 5, B_GOLD),
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${B_HI}"/><stop offset=".5" stop-color="${B_MID}"/><stop offset="1" stop-color="${B_DARK}"/></linearGradient>` +
      `<radialGradient id="vig" cx=".5" cy=".5" r=".7"><stop offset=".45" stop-color="${B_DARK}" stop-opacity="0"/><stop offset="1" stop-color="${B_DARK}" stop-opacity=".55"/></radialGradient>` +
      `<pattern id="lat" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="translate(100 140) rotate(45)">` +
      `<path d="M0 0H14M0 0V14" stroke="${B_GOLD}" stroke-opacity=".26" ${sw(0.7)}/>` +
      `<circle r="1.3" fill="${B_GOLD}" fill-opacity=".55"/><circle cx="7" cy="7" r=".7" fill="${B_GOLD}" fill-opacity=".35"/></pattern>`,
  );
}
