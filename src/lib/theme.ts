import { useEffect, useState } from "react";

export type SiteTheme = "dark" | "light";

/** The light/dark preference shared by the dashboard, the story and the journal. */
export function useSiteTheme() {
  const [theme, setTheme] = useState<SiteTheme>(() => {
    try {
      return localStorage.getItem("unibench-theme-v2") === "light"
        ? "light"
        : "dark";
    } catch {
      return "dark";
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("unibench-theme", theme);
      localStorage.setItem("unibench-theme-v2", theme);
    } catch {
      /* Preferences remain available in memory. */
    }
  }, [theme]);
  return [theme, setTheme] as const;
}
