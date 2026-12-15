# No-Limit Texas Hold'em: Implementation Spec (2-10 players)

Based on TDA (Tournament Directors Association) rules, Robert's Rules of Poker, Bicycle, PokerNews and Wikipedia. Where sources differ, the choice made here is marked **[decision]**.

## 1. Table, button, blinds
- Seats 0..N-1 clockwise, N in 2..10. 52-card deck, no jokers, fresh shuffle every hand.
- **Dealer button (BTN)** marks the nominal dealer. It moves one seat clockwise each hand.
- **SB** = first active player clockwise of BTN. **BB** = next active player after SB. Blinds are "live": they count toward the player's first-round bet.
- Blind amounts are config: `bigBlind`, `smallBlind` (usually BB/2). No antes by default.
- If a blind is posted short because the player has fewer chips, the player is all-in for that amount. The bet to match stays at the full BB.
- **Heads-up (2 players):** BTN posts SB and the other player posts BB. BTN acts **first preflop** and **last on every later street**. The BB acts first on flop, turn and river.
- With 3 or more players, preflop action starts left of BB (UTG) and ends with the BB. Postflop action starts with the first active player left of BTN (SB if still in).

## 2. Deal
1. Post blinds.
2. Deal 2 hole cards each, one at a time, starting with SB and going clockwise, BTN last. Heads-up: BB first, BTN last.
3. Preflop betting round.
4. Burn 1, deal **flop** (3 community cards). Betting round.
5. Burn 1, deal **turn** (1 card). Betting round.
6. Burn 1, deal **river** (1 card). Betting round.
7. Showdown.
- Burn cards are discarded face down and never used. Total cards used: 2N + 3 burns + 5 board.
- If all remaining players are all-in (or only one player can still bet), skip betting and deal the remaining board cards (still burning). Optionally reveal hole cards first.
- If everyone folds to one player at any point, that player wins the pot with no showdown and cards are not shown.

## 3. Betting round mechanics
**Action order:** clockwise from the first-to-act player (see section 1). Folded and all-in players are skipped.

**Legal actions** (compute per player each turn):
| Action | Legal when | Effect |
|---|---|---|
| fold | always (except when check is free; UI may block this) | out of the hand, forfeits chips already in |
| check | `toCall == 0` | no chips, pass |
| bet | no bet yet this round (`currentBet == 0`) | opens betting, amount >= min bet |
| call | `toCall > 0` | match the current bet. If stack < toCall, call all-in for less |
| raise | a bet exists and the player is allowed to raise (see section 4) | raise to total >= `currentBet + minRaise` |
| all-in | always | wager the whole stack. Counts as bet/raise/call by size (see section 4) |

**State per round:** `currentBet` (highest total contribution this round), `minRaise` (size of last full raise), `lastAggressor`, per-player `committedThisRound`, `hasActedSinceLastFullRaise`.

**Round ends when**, among players who are not folded and not all-in, every one has acted and `committedThisRound == currentBet` (and the player is allowed to act, see "reopening"). Or when only one non-folded player remains (hand ends). If only one player is not all-in and no bet is outstanding above their commitment, no more action is needed.

**Preflop:** `currentBet = BB` at the start, `minRaise = BB`. The BB has the **option**: if everyone just calls (limps) to the BB, the BB may check or raise. The round does not end until the BB has acted.

**Postflop:** `currentBet = 0`, `minRaise = BB`.

## 4. Minimum bet and raise (no-limit)
- **Min opening bet** on any street = BB (or the remaining stack if smaller, which is all-in). Max = your stack.
- **Min raise:** the raise increment must be >= the largest bet or raise increment so far in this round. Example: BB 2, A raises to 8 (increment 6), B must re-raise to at least 14.
- Raising "to" amount: `raiseTo >= currentBet + minRaise`, `raiseTo <= committed + stack`. API should take the **total "raise to"** amount.
- After a legal full raise: `minRaise = raiseTo - previousCurrentBet`, `currentBet = raiseTo`, `lastAggressor = player`, and everyone else must act again.
- **All-in for less than a full raise (incomplete raise):**
  - It raises `currentBet` to the all-in amount, but `minRaise` is **unchanged**.
  - Players who have not yet acted since the last full raise may call, fold or raise normally. Players who **already acted** and face only an incomplete raise (the increment since their last action is less than `minRaise`) may only **call or fold. They cannot re-raise** (betting is not reopened for them).
  - If the cumulative increments of several incomplete all-ins add up to >= `minRaise`, betting is reopened to everyone. Track `raiseIncrementSinceLastAction` per player: they can re-raise only if it is >= `minRaise`. **[decision]** (TDA: any all-in of at least a full raise reopens. Smaller ones don't.)
  - An incomplete raise does not change `lastAggressor` for showdown purposes **[decision]**: use the last full bet/raise.
- All-in for less than a full call: just a short call, no effect on `currentBet`.
- No re-raise cap in no-limit. Min raise resets to BB at each new street.
- Reject string bets. Validate amounts as integers (chips). Blind and bet amounts are integers.

## 5. Pots and side pots
- Track `totalCommittedThisHand` per player.
- **Build pots when a round ends (or at showdown) by levels:**
  1. Sort distinct all-in totals ascending among players who put chips in (include folded players' chips as dead money in the levels they reach).
  2. For each level `L` (with previous level `P`): pot = sum over every player of `min(committed, L) - min(committed, P)`. Eligible = non-folded players with `committed >= L`.
  3. The final level (above the highest all-in) is the main contest among those still with chips.
  4. Merge adjacent pots with identical eligible sets.
- Example: A all-in 50, B all-in 120, C and D call 200. Main pot: 50x4 = 200 (A,B,C,D). Side 1: 70x3 = 210 (B,C,D). Side 2: 80x2 = 160 (C,D).
- A folded player's chips stay in the pots but they are never eligible.
- **Uncalled bet:** if the highest contributor's excess over the second-highest contribution is not matched, return the excess to them before building pots (it is never part of a pot, and never "shown").
- **Award:** each pot separately to the best hand among its eligible players. Ties split that pot equally.
- **Odd chip rule:** a pot that cannot be split evenly: the extra chip(s) go to the tied winner(s) first clockwise from the button (the seat closest to the left of BTN), one chip each in that order. Apply per pot. **[decision]** (TDA permits this. Some rooms give odd chips to the high-card suit, not used here.)
- If the winner of a side pot is the only eligible player (the others folded), they simply get it back without showdown.

## 6. Showdown
- Happens if 2+ players remain after the river betting round (including all-in runouts).
- **Order of showing:**
  - If there was a bet/raise on the final betting round, the **last player who made a full bet or raise** (the last aggressor) shows first. Then clockwise.
  - If the river was checked around, the first active player left of BTN shows first, then clockwise.
  - Preflop/earlier all-in with no more action: all hands in the all-in contest are revealed at once (everyone is all-in or called all-in).
- **Mucking:** a player who cannot beat the best shown hand may muck (discard face down) without showing. A hand that wins must be shown to claim the pot (engine auto-reveals winners). **[decision]** Engine auto-evaluates all hands, and any player who would lose may choose "muck" in the UI, but the server always keeps the cards for dispute logs. Any player in the all-in contest with a side pot must show.
- Cards speak: the engine evaluates, the player does not need to call their hand.
- Everyone in the hand is entitled to be the best 5 cards from 7 (see section 7).

## 7. Hand ranking (high to low)
Best five cards from the 7 available (2 hole + 5 board, any combination, including playing the board). Suits have no rank, so equal ranks in different suits tie.

| # | Hand | One-line meaning | Example | Tie-break |
|---|---|---|---|---|
| 1 | Straight flush (royal = A-high) | 5 in a row, same suit | 9h 8h 7h 6h 5h | highest top card |
| 2 | Four of a kind | 4 same rank | Kx Kx Kx Kx + 7 | quad rank, then kicker |
| 3 | Full house | trips + pair | 8 8 8 + 4 4 | trips rank, then pair rank |
| 4 | Flush | 5 same suit, not in sequence | Ah Jh 9h 6h 3h | compare cards high to low |
| 5 | Straight | 5 in a row, mixed suits | 10-9-8-7-6 | highest top card |
| 6 | Three of a kind | 3 same rank | Q Q Q + A 5 | trips rank, then 2 kickers |
| 7 | Two pair | two different pairs | J J 4 4 + K | high pair, low pair, kicker |
| 8 | One pair | 2 same rank | 9 9 + A K 3 | pair rank, then 3 kickers |
| 9 | High card | nothing else | A J 8 5 2 | five cards high to low |

- **Ace** is high (A-K-Q-J-10) or low in the **wheel** A-2-3-4-5 (a 5-high straight, the lowest straight). No wrap-around (Q-K-A-2-3 is not a straight). A-2-3-4-5 loses to 2-3-4-5-6.
- **Kicker:** an unpaired card used to break ties between hands of the same category. Only cards in the best 5 count, so with 7 cards pick the best remaining kickers.
- Equal five-card hands split the pot. Comparison is by rank only, never suit.
- Suggested encoding: score = [category, ...tiebreak ranks] compared lexicographically. Ranks 2..14 (ace 14, ace as 1 only for the wheel).
- Evaluate 21 combinations of 5 from 7, or use a lookup/bitmask evaluator.

## 8. Players: joining, leaving, button
- **Joining mid-game:** a new player sits in an empty seat and is dealt in starting next hand. **[decision]** They must post the BB (or wait for the BB to reach them) **[decision: simple option: new players wait until the BB passes them, then are dealt in without posting an extra blind]**. They never join during a hand.
- **Busting out:** a player with 0 chips after a hand is removed from the active list (spectator, may rebuy if the game allows rebuys). Do not deal them in.
- **Sitting out:** a sat-out player is skipped for dealing. Their blinds are not posted **[decision]**, but they cannot be dealt in unless they return before the next hand starts. If a player disconnects or times out during a hand: auto-check if free, otherwise auto-fold. Keep their chips.
- **Moving button rule (simple):** after each hand, the button moves to the next seat clockwise that has an active (dealt-in) player. SB and BB are the next two active seats after the button. Blinds never "skip" to avoid paying (a player cannot avoid the blinds by sitting out in this simple model, no dead button handling). If a player busts out of the SB or BB position, the next hand's button still advances normally to the next active seat, which may mean one player pays two blinds in a row. **[decision]** Dead-button/"dead blind" variants are not implemented.
- When the table drops to 2 players, switch to the heads-up rule (section 1). When it grows back to 3, restore the normal rule. Choose the button so no player misses the BB if possible, otherwise keep it simple as above.
- Min 2 players to start a hand. Max 10.
- First hand: pick the button randomly (or by high card).

## 9. Glossary (beginners)
- **Blinds:** forced bets by the two players left of the button (small blind, big blind) so there is always something to win.
- **Button (dealer button):** marker of the last player to act on each postflop street. It rotates every hand.
- **Hole cards:** your two private cards. **Community cards:** the five shared cards.
- **Flop / turn / river:** the first three board cards / the fourth / the fifth.
- **Preflop:** the betting round before any board cards.
- **Check / bet / call / raise / fold:** pass without betting / put in the first chips / match a bet / increase a bet / give up the hand.
- **All-in:** betting every chip you have. You can only win the part of the pot you covered.
- **Side pot:** extra pot formed when a short-stacked player is all-in and others keep betting.
- **Showdown:** the final reveal to see who wins.
- **Kicker:** the highest leftover card that breaks a tie, e.g. A-K beats A-Q when the board pairs an ace.
- **Nuts:** the best possible hand given the board.
- **Pot odds:** price to call compared with the pot. Calling 10 into a 40 pot (50 total) means you need about 20% equity (10 / 50).
- **UTG:** "under the gun", first to act preflop (left of BB). **Position:** acting later is an advantage.
- **Limp:** just calling the big blind preflop. **Muck:** discarding your hand without showing.
- **Chop:** splitting a pot after a tie. **Wheel:** the A-2-3-4-5 straight.
- **Stack:** the chips a player has. **Dead money:** chips from folded players in the pot.

## 10. Engine checklist (edge cases to test)
- Heads-up blinds and action order (BTN = SB acts first preflop, last postflop).
- BB option when everyone limps. Fold when check is free is allowed but should warn.
- Short blind all-in, short call all-in, incomplete raise not reopening (A bets 100, B raises to 200, C all-in 250: A may re-raise since A's increment 150 >= 100 min raise, but if C was all-in 250 after B's raise to 200 and B acts again, B sees only +50 and may only call/fold).
- Multiple side pots with a folded contributor. Uncalled bet returned.
- Odd-chip splitting, split pots with 3 winners. Wheel straight, board plays, flush vs straight flush.
- Everyone all-in preflop, auto-runout with burns. Player disconnects mid-hand.
- Chip conservation: sum of stacks + pots is constant at every step.

## Sources
- https://en.wikipedia.org/wiki/Texas_hold_%27em
- https://www.pokertda.com/poker-tda-rules/
- https://www.pokernews.com/poker-rules/texas-holdem.htm
- https://bicyclecards.com/how-to-play/texas-hold-em-poker/
- https://www.pagat.com/poker/variants/texasholdem.html
- Robert's Rules of Poker (Robert Ciaffone), widely mirrored.
