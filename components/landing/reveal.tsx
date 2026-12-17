"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

// Marks its drawing as seen the first time it scrolls into view, and globals.css
// builds it up from there, once. The server sends it unmarked, so without
// script, or for someone who has asked for less motion, it's simply all there.
export function Reveal({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = box.current;
    // One already on the screen is left alone, so nothing blinks out to come back.
    if (element === null || element.getBoundingClientRect().top < innerHeight) return;
    element.dataset.seen = "no";
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        element.dataset.seen = "yes";
        watch.disconnect();
      },
      { rootMargin: "0px 0px -20% 0px" },
    );
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  return <div ref={box}>{children}</div>;
}
