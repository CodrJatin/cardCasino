import { useEffect, useRef, useState } from "react";
import { MAX_ROOM_PEOPLE, type JoinRequestView, type RoomView } from "../../../shared/protocol";
import { actions, useStore } from "../lib/store";
import { toast } from "../lib/ui";
import { Avatar } from "./Avatar";
import { Icon } from "./Icons";

const EMPTY_REQUESTS: JoinRequestView[] = [];

function requestAvatar(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h) % 20;
}

export function usePendingRequests(room: RoomView): JoinRequestView[] {
  const meId = useStore((s) => s.me?.playerId);
  if (room.hostId !== meId) return EMPTY_REQUESTS;
  return room.joinRequests ?? EMPTY_REQUESTS;
}

/** Floating Google Meet-style prompt shown to the host whenever guests ask to join a locked room. */
export function JoinRequestsToast({ room, hidden = false }: { room: RoomView; hidden?: boolean }) {
  const requests = usePendingRequests(room);
  const [collapsed, setCollapsed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const prevIds = useRef<Set<string>>(new Set());
  const full = room.members.length >= MAX_ROOM_PEOPLE;

  // Pop back open whenever someone new knocks.
  useEffect(() => {
    const nextIds = new Set(requests.map((r) => r.id));
    let added = false;
    for (const id of nextIds) if (!prevIds.current.has(id)) added = true;
    prevIds.current = nextIds;
    if (added) setCollapsed(false);
    if (requests.length === 0) setCollapsed(false);
  }, [requests]);

  if (requests.length === 0 || hidden) return null;

  const admit = async (id: string, name: string) => {
    setBusyId(id);
    try {
      await actions.admit(id);
      toast(`${name} joined`);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusyId(null);
  };

  const deny = async (id: string) => {
    setBusyId(id);
    try {
      await actions.deny(id);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusyId(null);
  };

  const admitAll = async () => {
    setBusyId("__all__");
    try {
      await actions.admitAll();
    } catch (e) {
      toast((e as Error).message);
    }
    setBusyId(null);
  };

  if (collapsed) {
    return (
      <button
        type="button"
        className="jr-pill"
        onClick={() => setCollapsed(false)}
        aria-label={`${requests.length} waiting to join. Show requests`}
      >
        <Icon name="lock" size={14} />
        <span>
          {requests.length} {requests.length === 1 ? "person" : "people"} asking to join
        </span>
      </button>
    );
  }

  const head = requests[0];
  const extra = requests.length - 1;

  return (
    <div className="jr-toast" role="alertdialog" aria-label="Join request">
      <div className="jr-toast-head">
        <span className="jr-badge">
          <Icon name="lock" size={12} />
          {requests.length === 1 ? "Someone wants to join" : `${requests.length} people want to join`}
        </span>
        <button
          type="button"
          className="jr-min"
          onClick={() => setCollapsed(true)}
          aria-label="Minimize join request"
          title="Minimize"
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="jr-toast-body">
        <Avatar name={head.name} avatar={requestAvatar(head.id)} />
        <div className="jr-toast-txt">
          <b>{head.name}</b>
          <small>{full ? "The room is full" : "Asking to join the room"}</small>
        </div>
      </div>

      <div className="jr-toast-actions">
        <button
          type="button"
          className="btn sm ghost"
          disabled={busyId !== null}
          onClick={() => deny(head.id)}
        >
          Deny
        </button>
        <button
          type="button"
          className="btn sm gold"
          disabled={busyId !== null || full}
          onClick={() => admit(head.id, head.name)}
        >
          {busyId === head.id ? "Admitting…" : "Admit"}
        </button>
      </div>

      {extra > 0 && (
        <div className="jr-toast-foot">
          <span>
            +{extra} more waiting
          </span>
          <button
            type="button"
            className="jr-admit-all"
            disabled={busyId !== null || full}
            onClick={admitAll}
          >
            {busyId === "__all__" ? "Admitting…" : "Admit all"}
          </button>
        </div>
      )}
    </div>
  );
}

/** Compact list of pending admit requests shown at the top of the Players tab for the host. */
export function JoinRequestsSection({ room }: { room: RoomView }) {
  const requests = usePendingRequests(room);
  const [busyId, setBusyId] = useState<string | null>(null);
  const full = room.members.length >= MAX_ROOM_PEOPLE;

  if (requests.length === 0) return null;

  const admit = async (id: string, name: string) => {
    setBusyId(id);
    try {
      await actions.admit(id);
      toast(`${name} joined`);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusyId(null);
  };

  const deny = async (id: string) => {
    setBusyId(id);
    try {
      await actions.deny(id);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusyId(null);
  };

  const admitAll = async () => {
    setBusyId("__all__");
    try {
      await actions.admitAll();
    } catch (e) {
      toast((e as Error).message);
    }
    setBusyId(null);
  };

  return (
    <div className="jr-section" aria-label="Waiting to join">
      <div className="jr-section-head">
        <span>
          <Icon name="lock" size={12} /> Waiting to join ({requests.length})
        </span>
        {requests.length > 1 && (
          <button
            type="button"
            className="jr-admit-all"
            disabled={busyId !== null || full}
            onClick={admitAll}
          >
            Admit all
          </button>
        )}
      </div>
      <ul className="jr-list">
        {requests.map((r) => (
          <li key={r.id}>
            <Avatar name={r.name} avatar={requestAvatar(r.id)} />
            <div className="jr-name">
              <b>{r.name}</b>
              <small>{full ? "Room full" : "Asked to join"}</small>
            </div>
            <div className="jr-row-actions">
              <button
                type="button"
                className="jr-btn deny"
                disabled={busyId !== null}
                onClick={() => deny(r.id)}
              >
                Deny
              </button>
              <button
                type="button"
                className="jr-btn admit"
                disabled={busyId !== null || full}
                onClick={() => admit(r.id, r.name)}
              >
                Admit
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
