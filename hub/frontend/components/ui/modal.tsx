"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon";

// مودال موتور (AP.modal): .modal-backdrop > .modal با فوکوس‌تله، Esc، برگرداندن فوکوس
export function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const down = useRef(false);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dlg = ref.current;
    (dlg?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea") ?? dlg)?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key !== "Tab" || !dlg) return;
      const f = [...dlg.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),textarea,input:not([disabled]),select:not([disabled])")];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); opener?.focus?.({ preventScroll: true }); };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { down.current = e.target === e.currentTarget; }} onClick={(e) => { if (e.target === e.currentTarget && down.current) onClose(); }}>
      <div className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="modal-head"><h3>{title}</h3><button type="button" className="icon-btn" aria-label="بستن" onClick={onClose}><Icon name="x" /></button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// معادل AP.confirmBox / AP.askReason
export function ConfirmDialog({ title, message, confirmText = "تأیید", danger, askReason, onConfirm, onClose }: {
  title: string; message?: string; confirmText?: string; danger?: boolean; askReason?: string; onConfirm: (reason: string) => Promise<void> | void; onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <form className="form" onSubmit={async (e) => { e.preventDefault(); if (askReason && !reason.trim()) return; setBusy(true); try { await onConfirm(reason.trim()); } finally { setBusy(false); } }}>
        {message ? <p className="muted u-copy">{message}</p> : null}
        {askReason ? <label className="field"><span>{askReason}</span><textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label> : null}
        <div className="modal-actions">
          <button type="submit" className={`btn ${danger ? "danger" : "primary"}`} disabled={busy} aria-busy={busy}>{confirmText}</button>
          <button type="button" className="btn ghost" onClick={onClose}>انصراف</button>
        </div>
      </form>
    </Modal>
  );
}
