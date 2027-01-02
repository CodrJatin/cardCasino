import { TableLabel } from "../components/Felt";
import { OpenTable } from "../components/OpenTable";
import { RoomShell } from "../components/RoomShell";
import { Avatar } from "../components/Avatar";
import { useIsSpeaking } from "../components/VoiceControls";
import { MAX_TABLES, type RoomMember, type RoomView } from "../../../shared/protocol";
import { useMyTable, useStore } from "../lib/store";

/** The room floor: every table, who's at it, and who's free. */
export function Floor({ room }: { room: RoomView }) {
  const meId = useStore((s) => s.me?.playerId);
  const mine = useMyTable();
  const loose = room.members.filter((m) => !m.playing && !m.at);
  return (
    <RoomShell
      className="floor-screen"
      stage={
        <div className="floor">
          <header className="floor-head">
            <h1>{room.name}</h1>
            <p>
              {!room.tables.length
                ? "No tables open. Pick a game to start one."
                : mine
                  ? `Your seat at ${mine.tableName} is still yours.`
                  : "Sit down at a table, watch one, or open your own."}
            </p>
          </header>
          <div className="tcards">
            {room.tables.map((t) => <TableLabel key={t.id} table={t} />)}
            {room.tables.length < MAX_TABLES && (
              <section className="tcard-new" aria-labelledby="open-h">
                <h3 id="open-h">Open a table</h3>
                <OpenTable />
              </section>
            )}
          </div>
          {loose.length > 0 && (
            <section className="loose" aria-label="On the floor">
              <h3>On the floor</h3>
              <ul>{loose.map((m) => <Loose key={m.id} m={m} me={m.id === meId} />)}</ul>
            </section>
          )}
        </div>
      }
    />
  );
}

function Loose({ m, me }: { m: RoomMember; me: boolean }) {
  const speaking = useIsSpeaking(m.id);
  return (
    <li className={m.connected ? "" : "is-away"}>
      <Avatar name={m.name} avatar={m.avatar} className={speaking ? "is-speaking" : ""} />
      {me ? "You" : m.name}
    </li>
  );
}
