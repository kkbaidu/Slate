'use client';

import { useEffect } from 'react';

/** The shop's colour, and dark when the phone asks for it. */
export function useShopLook(accent: string) {
  useEffect(() => {
    const root = document.documentElement;
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { root.dataset.theme = dark.matches ? 'dark' : 'light'; };
    root.dataset.accent = accent;
    apply();
    dark.addEventListener('change', apply);
    return () => {
      dark.removeEventListener('change', apply);
      delete root.dataset.accent;
      delete root.dataset.theme;
    };
  }, [accent]);
}
