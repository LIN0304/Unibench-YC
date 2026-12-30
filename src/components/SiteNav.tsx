import type { ReactNode, RefObject } from "react";
import { Newspaper, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { navigationGroups, views } from "../lib/pages";
import { BrandMark } from "./BrandMark";
import { TopicFolders, useTopics } from "./TopicFolders";
import "./site-nav.css";
import "../cosmic/topics.css";

const HOME = "Learn";
const page = (href: string, label: string, Icon: LucideIcon, here = false) => (
  <a href={href} aria-current={here ? "page" : undefined}>
    <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
    <span>{label}</span>
  </a>
);

/** The dashboard's folders, as links, with Frontier Pulse as the open page. */
function Folders({ open, toggle }: ReturnType<typeof useTopics>) {
  return (
    <TopicFolders
      topics={navigationGroups.map(({ label, ids }) => ({
        label,
        items: [
          ...ids.map((id): ReactNode => {
            const view = views.find((entry) => entry.id === id)!;
            const query = id === "dashboard" ? "" : `?view=${id}`;
            return page(`/dashboard${query}`, view.label, view.icon);
          }),
          ...(label === HOME
            ? [page("/pulse", "Frontier Pulse", Newspaper, true)]
            : []),
        ],
      }))}
      {...{ open, toggle }}
      current={HOME}
    />
  );
}

/**
 * The same sidebar as the dashboard's, for Frontier Pulse, which loads
 * without the dashboard: a rail where there is room for one, and a drawer
 * that the page's menu button opens where there is not.
 */
export function SiteNav({
  drawer,
}: {
  drawer: RefObject<HTMLDialogElement | null>;
}) {
  const folders = useTopics(HOME);
  return (
    <>
      <nav className="site-nav site-rail" aria-label="Workspace navigation">
        <a className="site-brand" href="/" aria-label="UniBench home">
          <BrandMark />
          <span>UniBench</span>
        </a>
        <Folders {...folders} />
      </nav>
      <dialog
        ref={drawer}
        id="site-drawer"
        className="site-nav site-drawer"
        aria-label="Workspace menu"
        onClick={(event) => {
          if (event.target === drawer.current) drawer.current.close();
        }}
      >
        <nav aria-label="Mobile workspaces">
          <div className="site-heading">
            <span>Navigate UniBench</span>
            <button
              className="front-button"
              aria-label="Close navigation"
              onClick={() => drawer.current!.close()}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="mobile-global-nav">
            <Folders {...folders} />
          </div>
        </nav>
      </dialog>
    </>
  );
}
