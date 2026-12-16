/**
 * cardCasino suit shapes, drawn once on a 100 x 100 box (optical centre ~ (50, 50)).
 * Used by the corner indices (inline <path>), the pip/ace/court art (SVG images) and MiniCard.
 */
import type { Suit } from "../../../../shared/cards";

export const SUIT_PATH: Record<Suit, string> = {
  // spade: inverted heart with a slim flared stem
  s:
    "M50 4C58 18 74 30 85 41C93 49 96 56 96 63C96 76 86 85 74 85C65 85 58 81 54 74C54.6 84 58.5 90 67 96H33C41.5 90 45.4 84 46 74C42 81 35 85 26 85C14 85 4 76 4 63C4 56 7 49 15 41C26 30 42 18 50 4Z",
  // heart: full lobes, soft point
  h:
    "M50 94C45 87 33 78 22 67C11 56 4 46 4 33C4 18 15 7 29 7C39 7 46 13 50 21C54 13 61 7 71 7C85 7 96 18 96 33C96 46 89 56 78 67C67 78 55 87 50 94Z",
  // diamond: gently curved sides
  d: "M50 3C57 18 70 36 86 50C70 64 57 82 50 97C43 82 30 64 14 50C30 36 43 18 50 3Z",
  // club: three lobes, waist and a flared stem
  c:
    "M50 4C61 4 70 13 70 24C70 31 66.5 37 61 40.5C64 38.6 67.5 37.5 71.5 37.5C83 37.5 92 46.5 92 58C92 69.5 83 78.5 71.5 78.5C63 78.5 56.5 74 53.6 67.5C54.2 81 58 89 67 96H33C42 89 45.8 81 46.4 67.5C43.5 74 37 78.5 28.5 78.5C17 78.5 8 69.5 8 58C8 46.5 17 37.5 28.5 37.5C32.5 37.5 36 38.6 39 40.5C33.5 37 30 31 30 24C30 13 39 4 50 4Z",
};

/** Four-point star used for jokers (same 100 x 100 box). */
export const STAR_PATH =
  "M50 2C53 30 58 42 98 50C58 58 53 70 50 98C47 70 42 58 2 50C42 42 47 30 50 2Z";
