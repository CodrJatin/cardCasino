import { useEffect, useRef } from "react";
import { answerConfirm, useUI } from "../lib/ui";

/** Global confirm dialog driven by askConfirm(). Enter confirms, Escape cancels. */
export function ConfirmDialog() {
  const c = useUI((s) => s.confirm);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!c) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") answerConfirm(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [c]);
  if (!c) return null;
  return (
    <div className="overlay is-on confirm-overlay" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.target === e.currentTarget && answerConfirm(false)}>
      <div className="confirm">
        <h2 id="confirm-title">{c.title}</h2>
        {c.body && <p>{c.body}</p>}
        <div className="confirm-actions">
          <button className="btn ghost" onClick={() => answerConfirm(false)}>{c.cancelLabel ?? "Cancel"}</button>
          <button ref={okRef} className={"btn " + (c.danger ? "danger" : "gold")} onClick={() => answerConfirm(true)}>{c.confirmLabel ?? "OK"}</button>
        </div>
      </div>
    </div>
  );
}
