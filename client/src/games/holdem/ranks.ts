/** Beginner reference: the 10 hand categories, low → high (index = evaluator category). */
export const HAND_RANKS = [
  { name: "High Card", blurb: "Nothing connects, so your highest card plays.", ex: ["As", "Jd", "8c", "5h", "2s"], used: 1 },
  { name: "One Pair", blurb: "Two cards of the same rank.", ex: ["Kh", "Kc", "9s", "6d", "3c"], used: 2 },
  { name: "Two Pair", blurb: "Two different pairs.", ex: ["Qs", "Qd", "7h", "7c", "4s"], used: 4 },
  { name: "Three of a Kind", blurb: "Three cards of the same rank. Also called a set or trips.", ex: ["8h", "8d", "8s", "Kc", "2d"], used: 3 },
  { name: "Straight", blurb: "Five ranks in a row, in any suits. A-2-3-4-5 counts too.", ex: ["9c", "8d", "7s", "6h", "5c"], used: 5 },
  { name: "Flush", blurb: "Any five cards of the same suit.", ex: ["Ah", "Jh", "9h", "6h", "2h"], used: 5 },
  { name: "Full House", blurb: "Three of a kind plus a pair.", ex: ["Td", "Ts", "Tc", "4h", "4d"], used: 5 },
  { name: "Four of a Kind", blurb: "All four cards of one rank.", ex: ["Js", "Jh", "Jd", "Jc", "7s"], used: 4 },
  { name: "Straight Flush", blurb: "A straight with every card in the same suit.", ex: ["8s", "7s", "6s", "5s", "4s"], used: 5 },
  { name: "Royal Flush", blurb: "A-K-Q-J-10 all in one suit. The best hand there is.", ex: ["Ad", "Kd", "Qd", "Jd", "Td"], used: 5 },
];

export const GLOSSARY = [
  { term: "Blinds", text: "Two forced bets that start each hand, so there's always something to win." },
  { term: "Dealer button", text: "Marks who deals. It moves one seat to the left each hand, and the blinds move with it." },
  { term: "Flop, turn, river", text: "The shared cards: first 3, then 1, then 1, with a round of betting after each." },
  { term: "Kicker", text: "Your highest card outside the hand itself. It settles ties: a pair of Kings with an Ace beats a pair of Kings with a Queen." },
  { term: "All-in", text: "Betting every chip you have. If others bet more than you can match, you can only win the part you matched." },
  { term: "Pot odds", text: "What a call costs compared with the size of the pot. A cheap call into a big pot is easier to justify." },
];
