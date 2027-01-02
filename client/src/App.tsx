import { useEffect } from "react";
import { Sprite, Icon } from "./components/Icons";
import { RankingsModal } from "./components/RankingsModal";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { parseRoute, usePath } from "./lib/router";
import { useStore } from "./lib/store";
import { closeModal, useUI } from "./lib/ui";
import { Home } from "./screens/Home";
import { RoomRoute } from "./screens/Room";
import { DeckPreview } from "./screens/DeckPreview";

export function App() {
  const route = parseRoute(usePath());
  const connected = useStore((s) => s.connected);
  const everConnected = useStore((s) => s.everConnected);
  const toast = useUI((s) => s.toast);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeModal();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Sprite />
      <div className="ambient" />
      {route.name === "home" && <Home />}
      {route.name === "room" && <RoomRoute key={route.code} code={route.code} tableNo={route.tableNo} />}
      {route.name === "cards" && <DeckPreview />}
      <RankingsModal />
      <ConfirmDialog />
      {everConnected && !connected && (
        <div className="net-banner" role="status">
          <Icon name="wifi" /> Reconnecting<span className="waiting-dots"><i /><i /><i /></span>
        </div>
      )}
      {toast && (
        <div className="toast" key={toast.id} role="status">
          <Icon name="check" /> {toast.text}
        </div>
      )}
    </>
  );
}
