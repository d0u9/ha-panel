import { House } from "lucide-react";
import { useState } from "react";
import { usePanelData } from "../backend/panel-data";
import type { Panel, Route } from "../core/panel";
import type { DataSubpage, Subpage } from "../core/subpage";
import { usePanels, useUser } from "../ha/hass-hooks";
import labels from "./en.json";
import { panelNavigation } from "./navigation";
import { subpages } from "./registry";

interface ShellProps {
  panel?: Panel;
  route?: Route;
  narrow: boolean;
}

function LoadedPage({ page, narrow }: { page: DataSubpage<unknown>; narrow: boolean }) {
  const { data, reload, refreshError } = usePanelData(page);
  return (
    <>
      {refreshError && <p role="alert">{refreshError}</p>}
      <page.Component data={data} reload={reload} narrow={narrow} />
    </>
  );
}

// A visited page stays mounted while hidden, so it keeps its view state
// (selected view, search, sort) when the user returns to it.
function KeptPages({
  pages,
  selected,
  narrow,
}: {
  pages: readonly Subpage<unknown>[];
  selected: Subpage<unknown>;
  narrow: boolean;
}) {
  return pages.map((page) => (
    <div key={page.id} style={{ display: page === selected ? "contents" : "none" }}>
      {page.dataFiles ? (
        <LoadedPage page={page} narrow={narrow} />
      ) : (
        <page.Component narrow={narrow} />
      )}
    </div>
  ));
}

export function Shell({ panel, route, narrow }: ShellProps) {
  const user = useUser();
  const panels = usePanels();
  const title = panel?.config?.ha_panel?.title;
  const { selected, links } = panelNavigation(subpages, panel, route, panels, user);
  const [visited, setVisited] = useState<readonly string[]>([]);
  if (selected && !visited.includes(selected.id)) setVisited([...visited, selected.id]);
  const allowed = new Set(links.map(({ id }) => id));
  const visitedPages = subpages.filter(({ id }) => visited.includes(id) && allowed.has(id));

  return (
    <div className="panel-shell">
      <nav className="panel-navigation" aria-label={title}>
        <span className="inline-flex items-center gap-2 font-semibold">
          <House aria-hidden="true" size={17} /> {title}
        </span>
        {links.map(({ id, title, href }) => (
          <a
            className="panel-tab"
            key={id}
            href={href}
            aria-current={id === selected?.id ? "page" : undefined}
          >
            {title}
          </a>
        ))}
      </nav>
      {!user ? (
        <p role="status">Waiting for Home Assistant…</p>
      ) : selected ? (
        <KeptPages pages={visitedPages} selected={selected} narrow={narrow} />
      ) : links.length === 0 ? (
        <p role="alert">{labels.noAccess}</p>
      ) : (
        <p role="alert">This page is unavailable.</p>
      )}
    </div>
  );
}
