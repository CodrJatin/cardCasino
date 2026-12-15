import { useEffect } from "react";
import { Sprite, Icon } from "./components/Icons";
import { RankingsModal } from "./components/RankingsModal";
import { parseRoute, usePath } from "./lib/router";
import { useStore } from "./lib/store";
import { closeModal, useUI } from "./lib/ui";
import { Home } from "./screens/Home";
import { Create } from "./screens/Create";
import { TableRoute } from "./screens/TableRoute";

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
      {route.name === "create" && <Create />}
      {route.name === "table" && <TableRoute code={route.code} />}
      <RankingsModal />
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
