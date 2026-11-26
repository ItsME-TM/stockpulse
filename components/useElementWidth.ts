'use client';

import { useLayoutEffect, useRef, useState } from 'react';

// Width of an element in CSS pixels, kept up to date as the screen resizes or rotates.
// Charts draw in real pixels with it, so text and dots stay the same size on a phone and on a desktop
// instead of the whole picture shrinking with the screen.
export function useElementWidth<T extends HTMLElement>(fallbackWidth: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallbackWidth);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const measured = Math.round(entries[0].contentRect.width);
      if (measured > 0) setWidth(measured);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}
