"use client";
import { useEffect, useState } from "react";

type Theme = "light" | "dark";
const current = (): Theme => (document.documentElement.getAttribute("data-theme") as Theme | null) ?? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => setTheme(current()), []);
  if (theme === null) return null;
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" aria-label={next === "light" ? "تم روشن" : "تم تیره"} title={next === "light" ? "تم روشن" : "تم تیره"}
      onClick={() => { document.documentElement.setAttribute("data-theme", next); try { localStorage.setItem("theme", next); } catch {} setTheme(next); }}
      style={{ position: "fixed", insetInlineEnd: 16, insetBlockEnd: 16, width: 44, borderRadius: 999, background: "var(--card)", boxShadow: "var(--shadow-2)", zIndex: 50 }}>
      {theme === "dark" ? "☀" : "☾"}
    </button>
  );
}
