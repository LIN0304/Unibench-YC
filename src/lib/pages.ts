import {
  Activity,
  Atom,
  BookOpenText,
  Box,
  CalendarRange,
  Database,
  GitCompareArrows,
  History,
  House,
  LayoutDashboard,
  Layers3,
  Network,
  Orbit,
  Radio,
  Scan,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { View } from "./views";

/** The dashboard's pages and the folders they lie in: every menu's list. */
export const views: { id: View; label: string; icon: LucideIcon }[] = [
  { id: "dashboard", label: "Overview", icon: LayoutDashboard },
  { id: "continuum", label: "Pulse studio", icon: House },
  { id: "reviews", label: "Benchmark intelligence", icon: ShieldCheck },
  { id: "frontier", label: "Frontier lab", icon: Atom },
  { id: "board", label: "Leaderboard", icon: Trophy },
  { id: "launches", label: "Model releases", icon: CalendarRange },
  { id: "since", label: "Every release", icon: History },
  { id: "live", label: "Fetch & pricing", icon: Radio },
  { id: "observatory", label: "Observatory", icon: Scan },
  { id: "space", label: "Model space", icon: Box },
  { id: "models", label: "Model scores", icon: Orbit },
  { id: "monitor", label: "Agent monitor", icon: Workflow },
  { id: "router", label: "Score router", icon: SlidersHorizontal },
  { id: "explore", label: "Benchmark catalog", icon: Network },
  { id: "lineage", label: "Benchmark graph", icon: Share2 },
  { id: "ontology", label: "Ontology", icon: Layers3 },
  { id: "releases", label: "Report coverage", icon: Activity },
  { id: "sources", label: "Sources", icon: Database },
  { id: "evidence", label: "Evidence", icon: ShieldCheck },
  { id: "compare", label: "Comparison lab", icon: GitCompareArrows },
  { id: "journal", label: "Journal", icon: BookOpenText },
];
/** Frontier Pulse stands on its own page and comes last, under Learn. */
export const navigationGroups: { label: string; ids: View[] }[] = [
  {
    label: "Discover",
    ids: [
      "dashboard",
      "continuum",
      "board",
      "frontier",
      "launches",
      "since",
      "observatory",
      "space",
      "models",
    ],
  },
  {
    label: "Research",
    ids: ["reviews", "explore", "lineage", "compare", "ontology", "releases"],
  },
  {
    label: "Operations",
    ids: ["live", "monitor", "router", "sources", "evidence"],
  },
  { label: "Learn", ids: ["journal"] },
];
