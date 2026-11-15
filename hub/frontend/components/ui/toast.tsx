"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

// توست موتور (AP.toast): یک عنصر #toast با .toast / .toast.err؛ موفق ۲٫۲ ثانیه، خطا ۳ ثانیه
type Item = { msg: string; err: boolean };
const Ctx = createContext<(msg: string, err?: boolean) => void>(() => undefined);
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const queue = useRef<Item[]>([]);
  const busy = useRef(false);
  const [cur, setCur] = useState<Item | null>(null);
  const [visible, setVisible] = useState(false);
  const nextRef = useRef<() => void>(() => undefined);
  const next = useCallback(() => {
    if (busy.current || queue.current.length === 0) return;
    busy.current = true;
    const item = queue.current.shift()!;
    setCur(item); setVisible(true);
    setTimeout(() => { setVisible(false); setTimeout(() => { busy.current = false; nextRef.current(); }, 180); }, item.err ? 3000 : 2200);
  }, []);
  useEffect(() => { nextRef.current = next; }, [next]);
  const push = useCallback((msg: string, err = false) => { queue.current.push({ msg, err }); next(); }, [next]);
  useEffect(() => () => { queue.current = []; }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div id="toast" className={`toast${cur?.err ? " err" : ""}${visible ? "" : " hidden"}`} role={cur?.err ? "alert" : "status"}>{cur?.msg}</div>
    </Ctx.Provider>
  );
}
