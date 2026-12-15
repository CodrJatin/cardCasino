/* Card rendering + hand evaluation (shared by the mock; the evaluator
   will move to /shared in the real build). */
(function () {
  const SUITS = {
    s: { name: "spades", red: false },
    h: { name: "hearts", red: true },
    d: { name: "diamonds", red: true },
    c: { name: "clubs", red: false },
  };
  const RANKS = "23456789TJQKA";
  const RANK_LABEL = { T: "10" };
  const RANK_WORD = { 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine", T: "Ten", J: "Jack", Q: "Queen", K: "King", A: "Ace" };
  const RANK_PLURAL = { 6: "Sixes" };

  const suitSvg = (s) => `<svg viewBox="0 0 100 100" aria-hidden="true"><use href="#s-${s}"/></svg>`;

  // build a card element: code like "As", "Td"; opts.down for face-down
  function cardEl(code, opts = {}) {
    const el = document.createElement("div");
    el.className = "card";
    if (opts.cls) el.className += " " + opts.cls;
    if (!code) {
      el.classList.add("down");
      el.innerHTML = `<div class="face"></div><div class="back"></div>`;
      return el;
    }
    const r = code[0], s = code[1];
    el.dataset.code = code;
    if (SUITS[s].red) el.classList.add("red");
    if (opts.down) el.classList.add("down");
    const label = RANK_LABEL[r] || r;
    let center = `<div class="pip">${suitSvg(s)}</div>`;
    if ("JQK".includes(r) && window.FACE_ART && window.FACE_ART[r]) {
      el.classList.add("has-court");
      center += `<div class="court">${window.FACE_ART[r]}</div>`;
    } else if (r === "A") {
      el.classList.add("ace");
      center += `<div class="ace-art"><span class="ring"></span>${suitSvg(s)}</div>`;
    }
    el.setAttribute("aria-label", `${RANK_WORD[r]} of ${SUITS[s].name}`);
    el.innerHTML = `
      <div class="face">
        <div class="idx">${label}${suitSvg(s)}</div>
        ${center}
        <div class="idx br">${label}${suitSvg(s)}</div>
      </div>
      <div class="back"></div>`;
    return el;
  }

  function miniCard(code, dim) {
    const r = code[0], s = code[1];
    const sym = { s: "♠", h: "♥", d: "♦", c: "♣" }[s];
    return `<span class="mini-card${SUITS[s].red ? " red" : ""}${dim ? " dim" : ""}">${RANK_LABEL[r] || r}${sym}</span>`;
  }

  /* ---------------- evaluator ---------------- */
  const CATS = [
    { key: "high", name: "High Card", blurb: "Nothing connects — your highest card plays.", ex: ["As", "Jd", "8c", "5h", "2s"], used: 1 },
    { key: "pair", name: "One Pair", blurb: "Two cards of the same rank.", ex: ["Kh", "Kc", "9s", "6d", "3c"], used: 2 },
    { key: "two", name: "Two Pair", blurb: "Two different pairs.", ex: ["Qs", "Qd", "7h", "7c", "4s"], used: 4 },
    { key: "trips", name: "Three of a Kind", blurb: "Three cards of the same rank. Also called a set or trips.", ex: ["8h", "8d", "8s", "Kc", "2d"], used: 3 },
    { key: "straight", name: "Straight", blurb: "Five ranks in a row, any suits. A-2-3-4-5 counts.", ex: ["9c", "8d", "7s", "6h", "5c"], used: 5 },
    { key: "flush", name: "Flush", blurb: "Any five cards of the same suit.", ex: ["Ah", "Jh", "9h", "6h", "2h"], used: 5 },
    { key: "full", name: "Full House", blurb: "Three of a kind plus a pair.", ex: ["Td", "Ts", "Tc", "4h", "4d"], used: 5 },
    { key: "quads", name: "Four of a Kind", blurb: "All four cards of one rank.", ex: ["Js", "Jh", "Jd", "Jc", "7s"], used: 4 },
    { key: "sf", name: "Straight Flush", blurb: "A straight where every card shares a suit.", ex: ["8s", "7s", "6s", "5s", "4s"], used: 5 },
    { key: "royal", name: "Royal Flush", blurb: "A-K-Q-J-10 of one suit. The best hand there is.", ex: ["Ad", "Kd", "Qd", "Jd", "Td"], used: 5 },
  ];

  const rv = (c) => RANKS.indexOf(c[0]) + 2;
  const word = (v, plural) => {
    const r = RANKS[v - 2];
    const w = RANK_WORD[r];
    if (!plural) return w;
    return RANK_PLURAL[r] || w + "s";
  };

  function eval5(cards) {
    const vals = cards.map(rv).sort((a, b) => b - a);
    const suits = cards.map((c) => c[1]);
    const flush = suits.every((s) => s === suits[0]);
    const uniq = [...new Set(vals)];
    let straightHigh = 0;
    if (uniq.length === 5) {
      if (vals[0] - vals[4] === 4) straightHigh = vals[0];
      else if (vals.join() === "14,5,4,3,2") straightHigh = 5;
    }
    const counts = {};
    vals.forEach((v) => (counts[v] = (counts[v] || 0) + 1));
    const groups = Object.entries(counts).map(([v, n]) => [+v, n]).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const order = groups.map((g) => g[0]);
    let cat;
    if (straightHigh && flush) cat = straightHigh === 14 ? 9 : 8;
    else if (groups[0][1] === 4) cat = 7;
    else if (groups[0][1] === 3 && groups[1][1] === 2) cat = 6;
    else if (flush) cat = 5;
    else if (straightHigh) cat = 4;
    else if (groups[0][1] === 3) cat = 3;
    else if (groups[0][1] === 2 && groups[1][1] === 2) cat = 2;
    else if (groups[0][1] === 2) cat = 1;
    else cat = 0;
    const tie = straightHigh ? [straightHigh] : order;
    return { cat, score: [cat, ...tie], groups, straightHigh, vals };
  }

  const cmp = (a, b) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (a[i] || 0) - (b[i] || 0);
      if (d) return d;
    }
    return 0;
  };

  function combos(arr, k) {
    const out = [];
    const rec = (start, acc) => {
      if (acc.length === k) return out.push(acc.slice());
      for (let i = start; i < arr.length; i++) { acc.push(arr[i]); rec(i + 1, acc); acc.pop(); }
    };
    rec(0, []);
    return out;
  }

  // best hand from 2..7 cards; returns {cat, name, detail, cards (the 5 used), key (cards that "make" it)}
  function best(cards) {
    if (cards.length < 5) {
      // preflop / partial: describe pair or high card
      const vals = cards.map(rv).sort((a, b) => b - a);
      if (cards.length === 2 && vals[0] === vals[1]) {
        return { cat: 1, name: `Pair of ${word(vals[0], true)}`, detail: "A pocket pair — a strong start.", cards, key: cards };
      }
      const hi = cards.slice().sort((a, b) => rv(b) - rv(a));
      return { cat: 0, name: `${word(vals[0])} high`, detail: cards.length === 2 && cards[0][1] === cards[1][1] ? "Suited — flushes are possible." : "No pair yet. Wait for the flop.", cards, key: [hi[0]] };
    }
    let top = null;
    for (const c of combos(cards, 5)) {
      const e = eval5(c);
      if (!top || cmp(e.score, top.e.score) > 0) top = { e, c };
    }
    const { e, c } = top;
    const g = e.groups;
    let name, detail, key;
    const of = (v) => c.filter((x) => rv(x) === v);
    switch (e.cat) {
      case 9: name = "Royal Flush"; detail = "Unbeatable."; key = c; break;
      case 8: name = `Straight Flush`; detail = `${word(e.straightHigh)} high.`; key = c; break;
      case 7: name = `Four ${word(g[0][0], true)}`; detail = `${word(g[1][0])} kicker.`; key = of(g[0][0]); break;
      case 6: name = "Full House"; detail = `${word(g[0][0], true)} full of ${word(g[1][0], true)}.`; key = c; break;
      case 5: name = "Flush"; detail = `${word(e.vals[0])} high.`; key = c; break;
      case 4: name = "Straight"; detail = `${word(e.straightHigh)} high.`; key = c; break;
      case 3: name = `Three ${word(g[0][0], true)}`; detail = `Kickers: ${word(g[1][0])}, ${word(g[2][0])}.`; key = of(g[0][0]); break;
      case 2: name = "Two Pair"; detail = `${word(g[0][0], true)} and ${word(g[1][0], true)}.`; key = [...of(g[0][0]), ...of(g[1][0])]; break;
      case 1: name = `Pair of ${word(g[0][0], true)}`; detail = `${word(g[1][0])} kicker.`; key = of(g[0][0]); break;
      default: name = `${word(e.vals[0])} high`; detail = "No pair — your highest card plays."; key = [c.slice().sort((a, b) => rv(b) - rv(a))[0]];
    }
    return { cat: e.cat, name, detail, cards: c, key, score: e.score };
  }

  window.Cards = { cardEl, miniCard, best, CATS, RANKS, rv };
})();
