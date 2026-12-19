"use client";
import { useEffect } from "react";

/** Mount once on the landing page: fades/slides section headers and cards in as they scroll
 * into view. Pure progressive enhancement — everything is already visible without JS/CSS support. */
export function ScrollReveal() {
  useEffect(() => {
    const targets = document.querySelectorAll(".lp-sec-head, .lp-bento article, .lp-plan, .lp-steps li");
    targets.forEach((el) => el.classList.add("lp-reveal"));
    if (!("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
    );
    targets.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return null;
}
