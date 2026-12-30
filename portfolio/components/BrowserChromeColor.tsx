"use client";

import { useEffect } from 'react';

/** Everything on <html> that changes the page colour. */
const PAGE_COLOR_ATTRIBUTES = ['class', 'data-pref-paper', 'data-surface', 'data-chalkboard', 'data-paper-stock', 'data-disco'];

/** Paints the phone's browser bar in the page's own colour; the static meta tag only knows the default green board. */
export default function BrowserChromeColor() {
  useEffect(() => {
    const root = document.documentElement;
    const paint = () => {
      const color = getComputedStyle(root).getPropertyValue('--c-page').trim();
      if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
    };
    paint();
    const observer = new MutationObserver(paint);
    observer.observe(root, { attributes: true, attributeFilter: PAGE_COLOR_ATTRIBUTES });
    return () => observer.disconnect();
  }, []);

  return null;
}
