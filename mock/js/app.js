/* Deckhouse mock — screens, table rendering, and a scripted demo hand that
   runs on a small but rule-correct betting engine. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const fmt = (n) => n.toLocaleString("en-US");
  const { cardEl, miniCard, best, CATS } = window.Cards;
  const isPortrait = () => window.matchMedia("(max-width: 860px)").matches;
  const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  /* ------------------------------------------------------------
     Seat geometry (10 seats, clockwise from the bottom/hero seat)
     ------------------------------------------------------------ */
  function seatXY(seat, kind = "seat") {
    const deg = 90 + seat * 36 + (kind === "btn" ? 15 : 0);
    const a = (deg * Math.PI) / 180;
    const P = isPortrait();
    const R = {
      seat: P ? [41, 46] : [45, 45],
      bet: P ? [25, 28] : [30, 27],
      btn: P ? [31, 34] : [36, 33],
    }[kind];
    return { x: 50 + R[0] * Math.cos(a), y: 50 + R[1] * Math.sin(a) };
  }
  const place = (el, p) => { el.style.left = p.x + "%"; el.style.top = p.y + "%"; };

  function avatarHTML(p, ring) {
    return `<div class="avatar" style="--a1:${p.a[0]};--a2:${p.a[1]}">${p.ini}${
      ring ? '<svg class="ring" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" pathLength="100"/></svg>' : ""
    }</div>`;
  }

  /* ------------------------------------------------------------
     Demo data
     ------------------------------------------------------------ */
  const PLAYERS = [
    { seat: 0, name: "You", ini: "YO", a: ["#c9953f", "#6b4a1d"], stack: 2000, hole: ["As", "7s"], hero: true },
    { seat: 1, name: "Sana", ini: "SA", a: ["#5f9e86", "#1f4136"], stack: 1640, hole: ["8h", "4d"] },
    { seat: 2, name: "Jonas", ini: "JO", a: ["#7d6bc4", "#2d2552"], stack: 2380, hole: ["6c", "3h"] },
    { seat: 4, name: "Mira", ini: "MI", a: ["#b0577a", "#4f1f35"], stack: 2910, hole: ["Jh", "Jc"] },
    { seat: 5, name: "Kabir", ini: "KA", a: ["#4f7fb8", "#1f3554"], stack: 1220, hole: ["Qd", "Td"] },
    { seat: 7, name: "Tara", ini: "TA", a: ["#c2704a", "#55291a"], stack: 3050, hole: ["5d", "2c"] },
    { seat: 8, name: "Ollie", ini: "OL", a: ["#8a9a4b", "#363d19"], stack: 1780, hole: ["Kc", "Qc"] },
  ];
  const BOARD = ["Ad", "7c", "Js", "2s", "9s"];
  const BUTTON = 1, SB = 10, BB = 20;
  const SCRIPT = {
    pre: { Kabir: ["call"], Tara: ["fold"], Ollie: ["raise:60"], Sana: ["fold"], Jonas: ["fold"], Mira: ["call"] },
    flop: { Mira: ["check", "raise:240"], Kabir: ["check", "fold"], Ollie: ["bet:80", "fold"] },
    turn: { Mira: ["bet:300"] },
    river: { Mira: ["check", "call"] },
  };
  const COACH = {
    pre: () => `<b>Ace-Seven, both spades.</b> A playable hand: the Ace is the top card, and matching suits can make a flush. Calling to see the flop is fine.`,
    flop: (b) => b.cat >= 2
      ? `<b>${b.name}!</b> Your Ace and Seven both paired the board. That's strong. Careful: a big raise here can mean three of a kind.`
      : `${b.name}. ${b.detail}`,
    turn: () => `<b>Two pair, and 4 spades between your cards and the board.</b> One more spade on the river makes you a flush.`,
    river: (b) => b.cat >= 5
      ? `<b>Flush, Ace high.</b> Only a full house or better beats you. A good moment to bet.`
      : `${b.name}. ${b.detail}`,
  };

  /* ------------------------------------------------------------
     Screens
     ------------------------------------------------------------ */
  let current = null;
  function go(name, opts = {}) {
    $$(".screen").forEach((s) => s.classList.toggle("is-active", s.id === "screen-" + name));
    $$(".mocknav [data-go]").forEach((b) => b.classList.toggle("is-on", b.dataset.go === name));
    $("#mocknav").classList.toggle("tucked", name === "table");
    const prev = current;
    current = name;
    if (name === "lobby" && prev !== "lobby") Lobby.start();
    if (name === "table") {
      layoutTable();
      if (opts.fresh !== false) Hand.start();
    } else Hand.stop();
  }

  async function shuffleThen(fn) {
    const sh = $("#shuffle");
    const rig = $("#deckRig");
    rig.innerHTML = "";
    for (let i = 0; i < 10; i++) {
      const c = cardEl(null, { cls: i % 2 ? "l" : "r" });
      c.style.setProperty("--i", i);
      c.style.animationDelay = i * 0.035 + "s";
      c.style.zIndex = i;
      rig.appendChild(c);
    }
    sh.classList.add("is-on");
    const lbl = $("#shuffleLbl");
    lbl.textContent = "Shuffling the deck";
    setTimeout(() => (lbl.textContent = "Finding your seat"), 900);
    await new Promise((r) => setTimeout(r, 1800));
    fn();
    sh.classList.remove("is-on");
  }

  /* ------------------------------------------------------------
     Home
     ------------------------------------------------------------ */
  function initHome() {
    const art = $("#heroArt");
    [["c1", "Qh"], ["c2", "As"], ["c3", "Kc"]].forEach(([k, c]) => art.querySelector("." + k).appendChild(cardEl(c)));
    $$("[data-cards]").forEach((host) => host.dataset.cards.split(",").forEach((c) => host.appendChild(cardEl(c))));
    const floats = $$(".float", art);
    window.addEventListener("pointermove", (e) => {
      if (current !== "home") return;
      const dx = e.clientX / innerWidth - 0.5, dy = e.clientY / innerHeight - 0.5;
      floats.forEach((f) => {
        const d = +f.dataset.depth;
        f.style.transform = `translate(${dx * d}px, ${dy * d}px)`;
      });
    });
    $("#joincode").addEventListener("input", (e) => (e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")));
  }

  /* ------------------------------------------------------------
     Create
     ------------------------------------------------------------ */
  function initCreate() {
    $$("[data-seg]").forEach((seg) =>
      seg.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        $$("button", seg).forEach((x) => x.classList.toggle("is-on", x === b));
      })
    );
    const r = $("#seatRange"), o = $("#seatOut");
    const upd = () => { o.textContent = r.value; r.style.setProperty("--p", ((r.value - 2) / 8) * 100 + "%"); };
    r.addEventListener("input", upd); upd();
    $$(".switch").forEach((s) => s.addEventListener("click", () => s.setAttribute("aria-checked", s.getAttribute("aria-checked") !== "true")));
  }

  /* ------------------------------------------------------------
     Lobby
     ------------------------------------------------------------ */
  const Lobby = {
    timers: [],
    start() {
      this.timers.forEach(clearTimeout);
      this.timers = [];
      const wrap = $("#lobbyTable");
      $$(".seat, .open-seat", wrap).forEach((e) => e.remove());
      $("#lobbyList").innerHTML = "";
      const order = ["You", "Mira", "Kabir", "Sana", "Jonas", "Tara", "Ollie"];
      const seated = new Set();
      const renderSeats = () => {
        $$(".seat, .open-seat", wrap).forEach((e) => e.remove());
        for (let s = 0; s < 10; s++) {
          const p = PLAYERS.find((x) => x.seat === s && seated.has(x.name));
          if (p) {
            const el = document.createElement("div");
            el.className = "seat";
            el.innerHTML = `<div class="pod">${avatarHTML(p)}<div class="info"><b>${p.name}</b><span>${fmt(2000)}</span></div></div>`;
            place(el, seatXY(s));
            wrap.appendChild(el);
          } else {
            const el = document.createElement("button");
            el.className = "open-seat";
            el.innerHTML = `<i>+</i>Invite`;
            el.title = "Copy invite link";
            el.addEventListener("click", () => toast(el, "Link copied"));
            place(el, seatXY(s));
            wrap.appendChild(el);
          }
        }
        $("#lobbyCount").textContent = seated.size;
        $("#lobbyCount2").textContent = seated.size;
      };
      const add = (name) => {
        const p = PLAYERS.find((x) => x.name === name);
        seated.add(name);
        const li = document.createElement("li");
        li.className = "enter";
        li.innerHTML = `${avatarHTML(p)}<div class="nm"><b>${p.name}${p.hero ? '<svg class="crown"><use href="#i-crown"/></svg>' : ""}</b><small>${p.hero ? "Host" : "Seat " + (p.seat + 1)}</small></div><span class="ready${p.hero || Math.random() > 0.3 ? "" : " no"}">${p.hero ? "Host" : "Ready"}</span>`;
        $("#lobbyList").appendChild(li);
        renderSeats();
      };
      order.slice(0, 4).forEach(add);
      order.slice(4).forEach((n, i) => this.timers.push(setTimeout(() => current === "lobby" && add(n), 1600 + i * 1700)));
    },
  };

  /* ------------------------------------------------------------
     Table layout (seats / tags / bets)
     ------------------------------------------------------------ */
  const seatEls = {}, betEls = {};
  function buildTable() {
    const t = $("#table");
    for (let s = 0; s < 10; s++) {
      const p = PLAYERS.find((x) => x.seat === s);
      if (p) {
        const el = document.createElement("div");
        el.className = "seat" + (seatXY(s).x < 50 ? " left-side" : "");
        el.dataset.seat = s;
        el.innerHTML = `<div class="pod"><div class="hole"></div>${avatarHTML(p, true)}<div class="info"><b>${p.name}</b><span class="stk">${fmt(p.stack)}</span></div></div>`;
        t.appendChild(el);
        seatEls[s] = el;
        const b = document.createElement("div");
        b.className = "bet";
        b.hidden = true;
        b.innerHTML = `<i class="chip"></i><span>0</span>`;
        t.appendChild(b);
        betEls[s] = b;
      } else {
        const el = document.createElement("button");
        el.className = "open-seat";
        el.dataset.open = s;
        el.innerHTML = `<i>+</i>Open seat`;
        el.title = "Invite a friend to this seat";
        el.addEventListener("click", () => toast(el, "Invite link copied"));
        t.appendChild(el);
      }
    }
    ["dealer", "sb", "bb"].forEach((k) => {
      const el = document.createElement("div");
      el.className = "pos-tag " + k;
      el.id = "tag-" + k;
      el.textContent = k === "dealer" ? "D" : k.toUpperCase();
      el.title = k === "dealer" ? "Dealer button" : k === "sb" ? "Small blind" : "Big blind";
      t.appendChild(el);
    });
  }
  function layoutTable() {
    $$("#table .seat").forEach((el) => place(el, seatXY(+el.dataset.seat)));
    $$("#table .open-seat").forEach((el) => place(el, seatXY(+el.dataset.open)));
    Object.entries(betEls).forEach(([s, el]) => place(el, seatXY(+s, "bet")));
  }
  function placeTags(btn, sb, bb) {
    place($("#tag-dealer"), seatXY(btn, "btn"));
    // blind tags sit just under each pod
    [["sb", sb], ["bb", bb]].forEach(([k, s]) => {
      const p = seatXY(s);
      const el = $("#tag-" + k);
      el.style.left = p.x + "%";
      el.style.top = `calc(${p.y}% + 30px)`;
      el.style.translate = "-50% 0";
    });
  }

  /* ------------------------------------------------------------
     Small UI helpers
     ------------------------------------------------------------ */
  function toast(el, text) {
    const old = el.innerHTML;
    el.innerHTML = el.classList.contains("open-seat") ? `<i>✓</i>${text}` : text;
    setTimeout(() => (el.innerHTML = old), 1400);
  }

  function renderRanks(myCat) {
    const list = [...CATS].map((c, i) => ({ ...c, i })).reverse();
    $("#ranksGrid").innerHTML = "";
    list.forEach((c) => {
      const d = document.createElement("div");
      d.className = "rank-card" + (c.i === myCat ? " is-me" : "");
      d.innerHTML = `<span class="n">${10 - c.i}</span><b>${c.name}</b><p>${c.blurb}</p><div class="ex"></div>`;
      const ex = $(".ex", d);
      c.ex.forEach((code, j) => ex.appendChild(cardEl(code, { cls: j >= c.used ? "dim" : "" })));
      $("#ranksGrid").appendChild(d);
    });
    $("#rankList").innerHTML = list
      .map((c) => `<div class="rank-item${c.i === myCat ? " is-me" : ""}"><span class="n">${10 - c.i}</span><b>${c.name}</b><p>${c.blurb}</p><div class="ex">${c.ex.map((x, j) => miniCard(x, j >= c.used)).join("")}</div></div>`)
      .join("");
  }

  const log = {
    clear() { $("#log").innerHTML = ""; },
    add(html, cls = "") {
      const li = document.createElement("li");
      if (cls) li.className = cls;
      li.innerHTML = html;
      $("#log").appendChild(li);
      li.scrollIntoView({ block: "nearest" });
    },
    act(p, text) {
      if (p.hero) text = text.replace(/^(\w+?)s\b/, "$1");
      this.add(`${avatarHTML(p)}<span><b>${p.name}</b> ${text}</span>`);
    },
    street(name, cards) { this.add(`${name}<span class="mini">${(cards || []).map((c) => miniCard(c)).join("")}</span>`, "street"); },
  };

  /* ------------------------------------------------------------
     Flying elements
     ------------------------------------------------------------ */
  function centerOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  async function fly(node, from, to, ms, extra = "") {
    node.classList.add("fly");
    node.style.left = from.x + "px";
    node.style.top = from.y + "px";
    node.style.translate = "-50% -50%";
    node.style.transitionDuration = ms + "ms";
    document.body.appendChild(node);
    await raf();
    node.style.transform = `translate(${to.x - from.x}px, ${to.y - from.y}px) ${extra}`;
    await new Promise((r) => setTimeout(r, ms));
    node.remove();
  }
  function deckPoint() {
    const r = $("#table").getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.3 };
  }

  /* ------------------------------------------------------------
     Hand engine (scoped per run so replays cancel cleanly)
     ------------------------------------------------------------ */
  let RUN = 0;
  const CANCEL = new Error("cancel");
  const Hand = {
    start() { run().catch((e) => { if (e !== CANCEL) console.error(e); }); },
    stop() { RUN++; },
  };

  function run() {
    const tok = ++RUN;
    const alive = () => { if (tok !== RUN) throw CANCEL; };
    const sleep = (ms) => new Promise((res, rej) => setTimeout(() => (tok === RUN ? res() : rej(CANCEL)), ms));

    const G = {
      players: PLAYERS.map((p) => ({ ...p, bet: 0, folded: false, allin: false, acted: false, won: 0 })),
      pot: 0, board: [], street: "pre", currentBet: 0, minRaise: BB,
      script: JSON.parse(JSON.stringify(SCRIPT)),
    };
    const hero = G.players.find((p) => p.hero);
    const bySeat = (s) => G.players.find((p) => p.seat === s);
    const live = () => G.players.filter((p) => !p.folded);
    const betsTotal = () => G.players.reduce((a, p) => a + p.bet, 0);
    function clockwiseFrom(seat) {
      const ps = G.players.slice().sort((a, b) => a.seat - b.seat);
      const i = ps.findIndex((p) => p.seat > seat);
      return i < 0 ? ps : [...ps.slice(i), ...ps.slice(0, i)];
    }
    const ring = clockwiseFrom(BUTTON);
    const sbP = ring[0], bbP = ring[1];

    /* ---- render helpers ---- */
    const seatEl = (p) => seatEls[p.seat];
    function updSeat(p) {
      const el = seatEl(p);
      $(".stk", el).textContent = p.allin && p.stack === 0 ? "All-in" : fmt(p.stack);
      el.classList.toggle("folded", p.folded);
      const b = betEls[p.seat];
      b.hidden = !p.bet;
      $("span", b).textContent = fmt(p.bet);
    }
    function badge(p, text, cls) {
      const pod = $(".pod", seatEl(p));
      $(".badge", pod)?.remove();
      if (!text) return;
      const b = document.createElement("span");
      b.className = "badge " + cls;
      b.textContent = text;
      pod.appendChild(b);
    }
    function setPot(n) {
      $("#potAmt").textContent = fmt(n);
      const pot = $("#pot");
      pot.classList.remove("bump"); void pot.offsetWidth; pot.classList.add("bump");
      setTimeout(() => pot.classList.remove("bump"), 300);
    }
    function setTurn(p, secs = 30) {
      $$("#table .seat").forEach((s) => s.classList.remove("turn"));
      if (!p) return;
      const el = seatEl(p);
      const c = $(".ring circle", el);
      c.style.animation = "none"; void c.offsetWidth;
      c.style.animation = `timer ${secs}s linear forwards`;
      el.classList.add("turn");
      $("#waitingWho").textContent = p.hero ? "you" : p.name;
    }

    /* ---- coach / hero helpers ---- */
    function refreshCoach(animate) {
      if (hero.folded) return;
      const all = [...hero.hole, ...G.board];
      const b = best(all);
      const nameEl = $("#handName");
      const changed = nameEl.textContent !== b.name;
      nameEl.textContent = b.name;
      if (changed && animate) { nameEl.classList.remove("up"); void nameEl.offsetWidth; nameEl.classList.add("up"); }
      $("#handSub").textContent = b.detail;
      $$("#ladder i").forEach((i, k) => { i.className = k < b.cat ? "on" : k === b.cat ? "cur" : ""; });
      // highlight the cards that make the hand
      const key = new Set(G.board.length ? b.key : []);
      $$("#board .card, #myCards .card").forEach((c) => c.classList.toggle("key", key.has(c.dataset.code)));
      renderRanks(b.cat);
      return b;
    }
    function showCoachTip() {
      const b = best([...hero.hole, ...G.board]);
      const t = COACH[G.street]?.(b);
      if (!t || !document.body.classList.contains("helpers-on")) return;
      $("#coachText").innerHTML = t;
      $("#coachPop").hidden = false;
    }
    function oddsIdle() {
      $("#oCall").textContent = "—";
      $("#oPot").textContent = fmt(G.pot + betsTotal());
      $("#oMeter").style.setProperty("--v", "0%");
      $("#oText").textContent = "Odds appear here when it's your turn.";
    }
    function updOdds() {
      const toCall = Math.min(G.currentBet - hero.bet, hero.stack);
      const potAfter = G.pot + betsTotal() + toCall;
      $("#oCall").textContent = fmt(toCall);
      $("#oPot").textContent = fmt(potAfter);
      const need = toCall ? Math.round((toCall / potAfter) * 100) : 0;
      $("#oMeter").style.setProperty("--v", need + "%");
      $("#oText").innerHTML = toCall
        ? `You risk <em>${fmt(toCall)}</em> to win <em>${fmt(potAfter - toCall)}</em>. Calling pays off if you win more than <em>${need}%</em> of the time, about 1 time in ${(potAfter / toCall).toFixed(1)}.`
        : "No bet to call. Checking is free.";
    }

    /* ---- chip movement ---- */
    async function chipsTo(p, amt) {
      const from = centerOf($(".avatar", seatEl(p)));
      const b = betEls[p.seat];
      b.hidden = false;
      const to = centerOf(b);
      const n = Math.min(3, 1 + Math.floor(amt / 60));
      const flights = [];
      for (let i = 0; i < n; i++) {
        const c = document.createElement("i");
        c.className = "chip" + (i % 2 ? " k" : "");
        flights.push(sleep(i * 60).then(() => fly(c, from, to, 380)));
      }
      updSeat({ ...p, bet: p.bet - amt }); // keep old bet visible during flight
      await Promise.all(flights);
      updSeat(p);
    }
    async function put(p, amt) {
      amt = Math.min(amt, p.stack);
      p.stack -= amt;
      p.bet += amt;
      if (p.stack === 0) p.allin = true;
      await chipsTo(p, amt);
      setPot(G.pot + betsTotal());
    }
    async function collect() {
      const potEl = $("#pot");
      const moving = G.players.filter((p) => p.bet);
      if (!moving.length) return;
      const potR = potEl.getBoundingClientRect(), tR = $("#table").getBoundingClientRect();
      const target = { x: ((potR.left + potR.width / 2 - tR.left) / tR.width) * 100, y: ((potR.top + potR.height / 2 - tR.top) / tR.height) * 100 };
      moving.forEach((p) => {
        const b = betEls[p.seat];
        place(b, target);
        b.style.opacity = "0";
      });
      await sleep(520);
      moving.forEach((p) => {
        G.pot += p.bet;
        p.bet = 0;
        const b = betEls[p.seat];
        b.style.transition = "none";
        b.hidden = true;
        b.style.opacity = "";
        place(b, seatXY(p.seat, "bet"));
        void b.offsetWidth;
        b.style.transition = "";
      });
      setPot(G.pot);
      G.currentBet = 0;
      G.minRaise = BB;
    }

    /* ---- dealing ---- */
    async function dealHole() {
      const order = clockwiseFrom(BUTTON);
      const my = $("#myCards");
      for (let round = 0; round < 2; round++) {
        for (const p of order) {
          const target = p.hero ? my : $(".hole", seatEl(p));
          const ghost = cardEl(null);
          ghost.classList.add("small");
          const flight = fly(ghost, deckPoint(), centerOf(target), 420, "rotate(" + (round ? 8 : -8) + "deg)");
          await sleep(85);
          flight.then(() => {
            if (tok !== RUN) return;
            const c = p.hero ? cardEl(p.hole[round], { down: true }) : cardEl(null);
            target.appendChild(c);
          });
        }
      }
      await sleep(600);
      $$("#myCards .card").forEach((c, i) => setTimeout(() => c.classList.remove("down"), i * 140));
      await sleep(500);
      refreshCoach(true);
    }
    async function dealBoard(n, name) {
      G.street = name.toLowerCase();
      $("#street").textContent = name;
      const codes = BOARD.slice(G.board.length, G.board.length + n);
      log.street(name, codes);
      const boardEl = $("#board");
      for (let i = 0; i < codes.length; i++) {
        const code = codes[i];
        const slot = $(".slot", boardEl);
        const ghost = cardEl(null);
        ghost.classList.add("small");
        await fly(ghost, deckPoint(), centerOf(slot), 300);
        const c = cardEl(code, { down: true });
        slot.replaceWith(c);
        await raf();
        c.classList.remove("down");
        G.board.push(code);
        await sleep(n === 3 ? 160 : 260);
      }
      await sleep(420);
      refreshCoach(true);
    }

    /* ---- actions ---- */
    function minRaiseTo() { return G.currentBet + G.minRaise; }
    async function apply(p, act, to) {
      const toCall = G.currentBet - p.bet;
      if (act === "check" && toCall > 0) act = "call";
      if (act === "call" && toCall === 0) act = "check";
      if ((act === "bet" || act === "raise") && to <= G.currentBet) act = toCall ? "call" : "check";
      if (act === "bet" && G.currentBet > 0) act = "raise";
      if (act === "raise" && G.currentBet === 0) act = "bet";

      if (act === "fold") {
        p.folded = true;
        badge(p, "Fold", "fold");
        updSeat(p);
        log.act(p, "folds");
        const hole = $(".hole", seatEl(p));
        hole.style.transition = "opacity .4s"; hole.style.opacity = "0";
      } else if (act === "check") {
        badge(p, "Check", "check");
        log.act(p, "checks");
      } else if (act === "call") {
        const amt = Math.min(toCall, p.stack);
        await put(p, amt);
        badge(p, p.allin ? "All-in" : "Call", p.allin ? "allin" : "call");
        log.act(p, `calls <em>${fmt(amt)}</em>`);
      } else {
        to = Math.max(to, minRaiseTo());
        to = Math.min(to, p.bet + p.stack);
        const raiseBy = to - G.currentBet;
        await put(p, to - p.bet);
        if (raiseBy >= G.minRaise) {
          G.minRaise = raiseBy;
          G.players.forEach((o) => { if (o !== p) o.acted = false; }); // full raise reopens action
        }
        G.currentBet = Math.max(G.currentBet, p.bet);
        badge(p, p.allin ? "All-in" : act === "bet" ? "Bet" : "Raise", p.allin ? "allin" : act);
        log.act(p, `${act === "bet" ? "bets" : "raises to"} <em>${fmt(p.bet)}</em>`);
      }
      p.acted = true;
    }

    function botMove(p) {
      const q = G.script[G.street]?.[p.name];
      const s = q && q.length ? q.shift() : "check";
      const [act, n] = s.split(":");
      return { act, to: +n || 0 };
    }

    function heroMove() {
      return new Promise((resolve, reject) => {
        const actions = $("#actions");
        const toCall = Math.min(G.currentBet - hero.bet, hero.stack);
        const maxTo = hero.bet + hero.stack;
        const minTo = Math.min(minRaiseTo(), maxTo);
        const range = $("#betRange"), amt = $("#betAmt");
        range.min = minTo; range.max = maxTo; range.step = 10;
        const canRaise = maxTo > G.currentBet && hero.stack > toCall;

        const setTo = (v) => {
          v = Math.max(minTo, Math.min(maxTo, Math.round(v / 10) * 10 || minTo));
          range.value = v; amt.value = v;
          range.style.setProperty("--p", ((v - minTo) / Math.max(1, maxTo - minTo)) * 100 + "%");
          const verb = v === maxTo ? "All-in" : G.currentBet ? "Raise to" : "Bet";
          $("#raiseLbl").innerHTML = `${verb} ${fmt(v)}`;
          $$("#sizing .preset").forEach((b) => b.classList.toggle("is-on", +b.dataset.v === v));
        };
        const potNow = G.pot + betsTotal();
        $$("#sizing .preset").forEach((b) => {
          const f = b.dataset.frac;
          const v = f === "min" ? minTo : Math.round((G.currentBet + (+f) * (potNow + toCall)) / 10) * 10;
          b.dataset.v = Math.max(minTo, Math.min(maxTo, v));
        });
        setTo(G.currentBet ? Math.max(minTo, G.currentBet * 3) : Math.round(potNow * 0.5 / 10) * 10);

        $("#callLbl").innerHTML = toCall ? (toCall >= hero.stack ? `All-in ${fmt(toCall)}` : `Call ${fmt(toCall)}`) : "Check";
        $("#callTip").innerHTML = toCall
          ? `<b>Call ${fmt(toCall)}</b>Match the current bet to stay in the hand and see what comes next.`
          : `<b>Check</b>Pass for free. Nobody has bet yet, so you stay in without adding chips.`;
        $("#raiseBtn").disabled = !canRaise;
        $("#sizing").style.visibility = canRaise ? "" : "hidden";
        updOdds();
        actions.classList.remove("idle");
        showCoachTip();

        const onRange = () => setTo(+range.value);
        const onAmt = () => setTo(+amt.value.replace(/\D/g, ""));
        const onPreset = (e) => { const b = e.target.closest(".preset"); if (b) setTo(+b.dataset.v); };
        const finish = (act) => {
          cleanup();
          actions.classList.add("idle");
          $("#coachPop").hidden = true;
          oddsIdle();
          resolve(act === "raise" ? { act: G.currentBet ? "raise" : "bet", to: +amt.value } : { act });
        };
        const onClick = (e) => { const b = e.target.closest("[data-act]"); if (b && !b.disabled) finish(b.dataset.act); };
        const onKey = (e) => {
          if (e.target.matches("input")) return;
          const k = e.key.toLowerCase();
          if (k === "f") finish("fold");
          if (k === "c") finish("call");
          if (k === "r" && canRaise) finish("raise");
        };
        const guard = setInterval(() => { if (tok !== RUN) { cleanup(); reject(CANCEL); } }, 200);
        function cleanup() {
          clearInterval(guard);
          range.removeEventListener("input", onRange);
          amt.removeEventListener("change", onAmt);
          $("#sizing").removeEventListener("click", onPreset);
          $(".act-row").removeEventListener("click", onClick);
          window.removeEventListener("keydown", onKey);
        }
        range.addEventListener("input", onRange);
        amt.addEventListener("change", onAmt);
        $("#sizing").addEventListener("click", onPreset);
        $(".act-row").addEventListener("click", onClick);
        window.addEventListener("keydown", onKey);
      });
    }

    async function bettingRound(afterSeat) {
      const seq = clockwiseFrom(afterSeat);
      G.players.forEach((p) => { p.acted = false; });
      let i = 0;
      for (let guard = 0; guard < 80; guard++) {
        alive();
        if (live().length === 1) break;
        const can = G.players.filter((p) => !p.folded && !p.allin);
        if (!can.length) break;
        if (can.every((p) => p.acted && p.bet === G.currentBet)) break;
        if (can.length === 1 && can[0].bet >= G.currentBet && (can[0].acted || G.players.some((o) => o.allin))) break;
        const p = seq[i++ % seq.length];
        if (p.folded || p.allin || (p.acted && p.bet === G.currentBet)) continue;
        setTurn(p, p.hero ? 30 : 30);
        let move;
        if (p.hero) move = await heroMove();
        else { await sleep(800 + Math.random() * 700); move = botMove(p); }
        alive();
        await apply(p, move.act, move.to);
        if (p.hero && move.act === "fold") heroFolded();
        await sleep(260);
      }
      setTurn(null);
      await sleep(350);
      G.players.forEach((p) => { if (!p.folded) badge(p, ""); });
    }

    function heroFolded() {
      $$("#myCards .card").forEach((c) => c.classList.add("dim"));
      $("#handName").textContent = "Folded";
      $("#handSub").textContent = "Watch how the hand plays out. Cards still in play are shown at the showdown.";
      $$("#ladder i").forEach((i) => (i.className = ""));
    }

    /* ---- showdown ---- */
    async function showdown() {
      setTurn(null);
      await collect();
      const contenders = live();
      $("#street").textContent = contenders.length > 1 ? "Showdown" : "";
      let winners, desc;
      if (contenders.length === 1) {
        winners = contenders;
        desc = "Everyone else folded";
      } else {
        // reveal
        log.street("Showdown");
        for (const p of contenders) {
          if (p.hero) continue;
          const hole = $(".hole", seatEl(p));
          hole.innerHTML = "";
          p.hole.forEach((code) => hole.appendChild(cardEl(code)));
          await raf();
          hole.classList.add("shown");
          await sleep(500);
          const b = best([...p.hole, ...G.board]);
          log.act(p, `shows <em>${b.name}</em>`);
        }
        const scored = contenders.map((p) => ({ p, b: best([...p.hole, ...G.board]) }));
        const cmp = (a, b) => { for (let i = 0; i < 6; i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
        scored.sort((a, b) => cmp(b.b.score, a.b.score));
        winners = scored.filter((s) => cmp(s.b.score, scored[0].b.score) === 0).map((s) => s.p);
        const wb = scored[0].b;
        desc = `${wb.name} · ${wb.detail.replace(/\.$/, "")}`;
        // highlight winning five
        const five = new Set(wb.cards);
        $$("#board .card").forEach((c) => { c.classList.remove("key"); c.classList.toggle(five.has(c.dataset.code) ? "win" : "dim", true); });
        winners.forEach((w) => {
          const holder = w.hero ? $("#myCards") : $(".hole", seatEl(w));
          $$(".card", holder).forEach((c) => { c.classList.remove("key"); c.classList.toggle(five.has(c.dataset.code) ? "win" : "dim", true); });
        });
        await sleep(700);
      }
      const share = Math.floor(G.pot / winners.length);
      // chips to winners
      for (const w of winners) {
        seatEl(w).classList.add("winner");
        const from = centerOf($("#pot")), to = centerOf($(".avatar", seatEl(w)));
        for (let i = 0; i < 5; i++) {
          const c = document.createElement("i");
          c.className = "chip" + (i % 2 ? " k" : "");
          sleep(i * 70).then(() => fly(c, from, to, 520)).catch(() => {});
        }
        w.stack += share;
        log.add(`${avatarHTML(w)}<span><b>${w.name}</b> ${w.hero ? "win" : "wins"} <em>${fmt(share)}</em></span>`, "win");
      }
      await sleep(600);
      G.pot = 0;
      setPot(0);
      winners.forEach(updSeat);
      const w = winners[0];
      const res = $("#result");
      res.innerHTML = `<div><span class="eyebrow">${w.hero ? "You win" : "Hand over"}</span><h3>${w.hero ? "Nicely played." : w.name + " takes it"}</h3><p><b>+${fmt(share)}</b> · ${desc}</p></div><button class="btn gold">Next hand <svg><use href="#i-arrow"/></svg></button>`;
      res.querySelector("button").addEventListener("click", () => Hand.start());
      $(".dock").classList.add("show-result");
      const plus = document.createElement("div");
      plus.className = "win-plus";
      plus.textContent = "+" + fmt(share);
      place(plus, seatXY(w.seat));
      $("#table").appendChild(plus);
      if (w.hero) { $("#handName").textContent = "You won!"; }
    }

    /* ---- main ---- */
    async function main() {
      // reset DOM
      $$("#table .win-plus").forEach((b) => b.remove());
      $(".dock").classList.remove("show-result");
      $("#board").innerHTML = "";
      for (let i = 0; i < 5; i++) { const s = document.createElement("div"); s.className = "slot"; $("#board").appendChild(s); }
      $("#myCards").innerHTML = "";
      $("#coachPop").hidden = true;
      $("#actions").classList.add("idle");
      $("#handName").textContent = "—";
      $("#handSub").textContent = "Cards are on their way.";
      $("#ladder").innerHTML = "<i></i>".repeat(10);
      $$("#ladder i").forEach((i, k) => (i.style.height = 6 + k * 1.7 + "px"));
      $("#street").textContent = "Pre-flop";
      log.clear();
      renderRanks(-1);
      G.players.forEach((p) => {
        const el = seatEl(p);
        el.classList.remove("winner", "folded", "turn");
        const hole = $(".hole", el);
        hole.innerHTML = ""; hole.className = "hole"; hole.style.opacity = "";
        badge(p, "");
        updSeat(p);
      });
      setPot(0);
      oddsIdle();
      placeTags(BUTTON, sbP.seat, bbP.seat);

      await sleep(500);
      log.street("Hand #14");
      log.add(`<span>Dealer button: <b>${bySeat(BUTTON).name}</b> · Blinds ${SB}/${BB}</span>`);
      await put(sbP, SB); log.act(sbP, `posts small blind <em>${SB}</em>`);
      await put(bbP, BB); log.act(bbP, `posts big blind <em>${BB}</em>`);
      G.currentBet = BB;
      await sleep(300);
      await dealHole();
      await bettingRound(bbP.seat);

      for (const [n, name] of [[3, "Flop"], [1, "Turn"], [1, "River"]]) {
        if (live().length < 2) break;
        await collect();
        await sleep(250);
        await dealBoard(n, name);
        await bettingRound(BUTTON);
      }
      await showdown();
    }
    return main();
  }

  /* ------------------------------------------------------------
     Global wiring
     ------------------------------------------------------------ */
  function initGlobal() {
    document.addEventListener("click", (e) => {
      const g = e.target.closest("[data-go]");
      if (g) {
        e.preventDefault();
        if (g.hasAttribute("data-shuffle")) shuffleThen(() => go("table"));
        else go(g.dataset.go);
        return;
      }
      const o = e.target.closest("[data-open]");
      if (o && !o.classList.contains("open-seat")) { e.preventDefault(); $("#ov-" + o.dataset.open).classList.add("is-on"); return; }
      if (e.target.closest("[data-close]") || e.target.classList.contains("overlay")) {
        $$(".overlay").forEach((x) => x.classList.remove("is-on"));
        return;
      }
      const c = e.target.closest("[data-copy]");
      if (c) toast(c, "Copied ✓");
    });
    window.addEventListener("keydown", (e) => { if (e.key === "Escape") $$(".overlay").forEach((x) => x.classList.remove("is-on")); });
    $("#replay").addEventListener("click", () => (current === "table" ? Hand.start() : shuffleThen(() => go("table"))));

    $$(".rail-tabs button").forEach((b) =>
      b.addEventListener("click", () => {
        $$(".rail-tabs button").forEach((x) => x.classList.toggle("is-on", x === b));
        $$(".rail-body").forEach((x) => x.classList.toggle("is-on", x.dataset.body === b.dataset.tab));
        if (b.dataset.tab === "chat") $(".dot", b)?.remove();
      })
    );
    $("#railToggle").addEventListener("click", () => { $("#game").classList.toggle("rail-closed"); setTimeout(layoutTable, 420); });
    window.addEventListener("resize", layoutTable);
  }

  window.Mock = {
    go,
    chat(form) {
      const input = form.querySelector("input");
      const v = input.value.trim();
      if (!v) return;
      const d = document.createElement("div");
      d.className = "msg me";
      d.innerHTML = `<div class="avatar" style="--a1:#c9953f;--a2:#6b4a1d">YO</div><div class="bubble"></div>`;
      d.querySelector(".bubble").textContent = v;
      $("#chatList").appendChild(d);
      input.value = "";
      d.scrollIntoView({ block: "end" });
    },
  };

  initHome();
  initCreate();
  buildTable();
  initGlobal();
  renderRanks(-1);
  const start = (location.hash || "#home").slice(1);
  go(["home", "create", "lobby", "table"].includes(start) ? start : "home");
})();
