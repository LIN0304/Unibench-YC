import { useEffect } from "react";
import { ContinuumFrame } from "./components/home/ContinuumFrame";
import { useSiteTheme } from "./lib/theme";
import "./site-home.css";

/** Frontier Pulse at `/`: the story in its frame, without the dashboard. */
export default function SiteHome() {
  const [, setTheme] = useSiteTheme();
  useEffect(() => {
    document.title = "Frontier Pulse — UniBench";
    // The journal's own theme switch writes the shared preference.
    const follow = (event: StorageEvent) => {
      if (event.key !== "unibench-theme-v2") return;
      if (event.newValue === "light" || event.newValue === "dark")
        setTheme(event.newValue);
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [setTheme]);
  return <ContinuumFrame />;
}
