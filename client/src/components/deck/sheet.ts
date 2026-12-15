/**
 * Turns the deck artwork into CSS once per card code: a single <style> element gets one rule per
 * code the first time that card renders, e.g.  .card[data-art="Ks"] { --art: url(data:...) }.
 * Card faces then draw `--art` as a background image, which the browser decodes and caches once.
 */
import type { Rank, Suit } from "../../../../shared/cards";
import { aceSvg, backSvg, bigSuitSvg, courtSvg, jokerSvg, pipSvg } from "./art";

const uri = (svg: string) =>
  `url("data:image/svg+xml,${svg
    .replace(/"/g, "'")
    .replace(/%/g, "%25")
    .replace(/#/g, "%23")
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E")}")`;

let sheet: CSSStyleSheet | null = null;
const done = new Set<string>();

function getSheet() {
  if (sheet || typeof document === "undefined") return sheet;
  const el = document.createElement("style");
  el.setAttribute("data-deckhouse-deck", "");
  document.head.appendChild(el);
  sheet = el.sheet as CSSStyleSheet;
  // shared images: backs (full + compact) and the four big suits for tiny cards
  const base: string[] = [
    `:root{--dk-back:${uri(backSvg())};--dk-back-sm:${uri(backSvg(true))}}`,
    ...(["s", "h", "d", "c"] as Suit[]).map((s) => `.card[data-suit="${s}"]{--art-sm:${uri(bigSuitSvg(s))}}`),
    `.card[data-art="XR"]{--art-sm:${uri(bigSuitSvg("xr"))}}`,
    `.card[data-art="XB"]{--art-sm:${uri(bigSuitSvg("xb"))}}`,
  ];
  for (const r of base) sheet.insertRule(r, sheet.cssRules.length);
  return sheet;
}

function artFor(code: string): string {
  if (code === "XR" || code === "XB") return jokerSvg(code === "XR");
  const r = code[0] as Rank;
  const s = code[1] as Suit;
  if (r === "A") return aceSvg(s);
  if (r === "J" || r === "Q" || r === "K") return courtSvg(r, s);
  return pipSvg(r, s);
}

/** Make sure the artwork rule for `code` exists. Cheap after the first call per code. */
export function ensureArt(code: string) {
  const sh = getSheet();
  if (!sh || done.has(code)) return;
  done.add(code);
  sh.insertRule(`.card[data-art="${code}"]{--art:${uri(artFor(code))}}`, sh.cssRules.length);
}

/** Make sure the back artwork exists (face-down cards). */
export function ensureDeck() {
  getSheet();
}

/** Raw SVG for tooling/previews. */
export const deckSvg = { artFor, back: backSvg };
