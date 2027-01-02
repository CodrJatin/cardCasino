# Product

<!-- impeccable:product-schema 1 -->

<!-- Inferred from the repository and the owner's brief; the owner delegated all product and design decisions. -->

## Platform

web

## Users

Friend groups (2 to 20 people) who already know each other and want a card night without being in one place. Most are beginners at poker. They join on laptops in the evening and on phones from a sofa or bed, usually while talking to each other.

## Product Purpose

A private room a friend group opens with one link, hangs out in for a whole evening, and plays cards in. One room holds several tables, so the group can split into different games, watch each other, and drift back together without leaving the call. Success is a night where nobody is ever stuck waiting with nothing to do.

## Positioning

The room outlives any single game. Going out of chips at Hold'em leads to a round of Bluff two tables over, with your seat and chip count kept, in the same voice call.

## Operating Context

One person opens a room and sends the link or six-letter code in a group chat. Everyone is on voice, either the built-in channel or their own. Sessions run one to several hours. People arrive late, drop off, lose signal and come back.

## Capabilities and Constraints

- Games: Texas Hold'em, Bluff, Joker (Old Maid). 2 to 15 players per table. Optional bots.
- Terminology: a **room** has one code and one voice channel. A **table** is one game inside a room. You **play** at one table at a time and can **watch** any.
- No accounts, no real money, no odds or strategy tips. Beginner help is hand names and the hand-rankings sheet only.
- The server is authoritative. Nobody, spectators included, ever receives another player's hidden cards.
- Rooms live in memory on one free Render instance.
- Voice runs on LiveKit's free plan, where connection minutes are the scarce resource.

## Brand Commitments

- Name: cardCasino.
- The illustrated deck in `client/src/components/deck/` (court cards, joker, aces, backs) is kept.
- Plain, warm language. No gambling hype.

## Evidence on Hand

No testimonials, user numbers or press exist. None may be invented.

## Product Principles

1. A room with one table is as simple as a single link to a game.
2. Nobody waits with nothing to do: there is always a table to join, open or watch.
3. Your turn outranks everything else on screen, wherever you are in the room.
4. Cards and people lead; controls stay out of the way.
5. Plain words over poker jargon.

## Accessibility & Inclusion

Keyboard operable, visible focus, 4.5:1 text contrast, suits distinguishable without colour alone, reduced motion respected, usable one-handed at 375px.
