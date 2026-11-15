// External (CSP forbids inline scripts). Applies the saved theme before first paint; falls back to the OS preference.
try { var t = localStorage.getItem("theme"); if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t); } catch (e) {}
