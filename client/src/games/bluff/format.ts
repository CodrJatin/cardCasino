import { RANK_WORD, rankLabel, type Rank } from "../../../../shared/cards";

const PLURAL: Record<Rank, string> = {
  "2": "Twos", "3": "Threes", "4": "Fours", "5": "Fives", "6": "Sixes", "7": "Sevens", "8": "Eights",
  "9": "Nines", T: "Tens", J: "Jacks", Q: "Queens", K: "Kings", A: "Aces",
};

/** "Kings" (or "King" for one). */
export const rankName = (r: Rank, n = 2) => (n === 1 ? RANK_WORD[r] : PLURAL[r]);
/** "3 Kings", "1 King". */
export const countOf = (n: number, r: Rank) => `${n} ${rankName(r, n)}`;
/** "as Kings", "as a King", "as an Ace". */
export const asClaim = (n: number, r: Rank) => (n === 1 ? `as ${r === "A" || r === "8" ? "an" : "a"} ${RANK_WORD[r]}` : `as ${PLURAL[r]}`);
export const cardsWord = (n: number) => `${n} card${n === 1 ? "" : "s"}`;
/** Short glyph for the claim plaque: "K", "10". */
export const rankGlyph = (r: Rank) => rankLabel(r);
