import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark" | "system";
const KEY = "folio-theme";
const resolve = (theme: Theme) =>
  theme === "dark" ||
  (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
    ? "dark"
    : "light";

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>("system");
  useEffect(() => {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark" || saved === "system") setThemeState(saved);
  }, []);
  useEffect(() => {
    const apply = () => (document.documentElement.dataset.theme = resolve(theme));
    apply();
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  const setTheme = useCallback((next: Theme) => {
    // Cross-fade the whole page between schemes where the browser can.
    const root = document.documentElement,
      scheme = resolve(next),
      swap = () => (root.dataset.theme = scheme),
      doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    if (
      root.dataset.theme !== scheme &&
      doc.startViewTransition &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      doc.startViewTransition(swap);
    else swap();
    setThemeState(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* Preference only. */
    }
  }, []);
  return { theme, setTheme };
}

/** Current resolved scheme, for libraries that need to be told. */
export function useScheme() {
  const [scheme, setScheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const read = () =>
      setScheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return scheme;
}
