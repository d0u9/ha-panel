import { House } from "lucide-react";
import type { Panel, Route } from "../core/panel";
import type { DataSubpage } from "../core/subpage";
import { usePanels, useUser } from "../data/hass-hooks";
import { usePanelData } from "../data/panel-data";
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

export function Shell({ panel, route, narrow }: ShellProps) {
  const user = useUser();
  const panels = usePanels();
  const title = panel?.config?.ha_panel?.title;
  const { selected, links } = panelNavigation(subpages, panel, route, panels, user);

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
      ) : selected?.dataFiles ? (
        <LoadedPage key={selected.id} page={selected} narrow={narrow} />
      ) : selected ? (
        <selected.Component narrow={narrow} />
      ) : links.length === 0 ? (
        <p role="alert">{labels.noAccess}</p>
      ) : (
        <p role="alert">This page is unavailable.</p>
      )}
    </div>
  );
}
