# Design

The look of cardCasino as built. Tokens live in `client/src/styles/app.css`.

## Idea

A private card room after dark. You move between lit tables in one room, and the tables are the
interface. Surfaces stay quiet so cards, people and the person to act stand out.

## Colour

| Token | Value | Use |
|---|---|---|
| `--ink-0` to `--ink-4` | `#06080c` to `#1f2836` | Page, panels, raised panels, controls |
| `--text`, `--text-2`, `--muted` | `#ece7dc`, `#b9b5ab`, `#929bab` | Main, secondary and small text |
| `--gold`, `--gold-hi` | `#e0b062`, `#f6d699` | The one main action, whose turn it is, selection, wins |
| `--cream`, `--card-red` | `#f3ecdf`, `#b8382f` | Playing cards only |
| `--danger`, `--ok` | `#d9655b`, `#7fc8a0` | Destructive or muted, speaking or good |

Each game has its own felt, set by `data-game`: Hold'em teal, Bluff oxblood, Joker aubergine. Felts
are always deep and lit from the centre, never flat or bright. The same felt colours the table, its
small version on the room floor, its number and its game button.

Keep to one gold button per area. Everything else is ink.

## Type

Fraunces for names, titles, amounts won and room codes; italic for emphasis and waiting states.
Manrope for controls and facts. Both are self-hosted. Nothing below 11.5px except tiny seat tags.

## Layout

- **Room shell:** 60px top bar (table tabs, game facts, voice, menu), stage, dock, 320px side panel
  with Chat and People. The panel becomes a drawer under 1180px and the tabs become one picker under
  1020px.
- **Floor:** a card per table with a live small felt, then "Open a table", then people not playing.
- **Table:** felt fills the stage, seats sit on its rim, your hand and actions are in the dock.
  Watchers get the watch bar in place of the dock.
- **Phone:** portrait felt that stretches to the free space, 40px or larger controls in reach.

## Patterns

- **Whose turn:** gold seat with a shrinking timer ring. If it's yours and you're elsewhere, the gold
  "It's your turn" prompt appears on every screen and its tab is marked. The dock makes room for it.
- **Prompts** that need an answer (someone knocking, someone calling) sit under the top bar. Notices
  move below them.
- **Motion:** cards deal, chips fly, felts grow from the floor into the table. All of it stops under
  reduced motion.

## Words

Plain and short: room, table, sit down, stand up, watch, deal. Buttons say what happens.

## Don't

Flat bright palettes, label or poster styling, text over cards, tips or odds, more than one gold
button competing in the same area.
