import { House } from "lucide-react";
import { useContext, useState } from "react";
import { usePanelData } from "../backend/panel-data";
import { ErrorBoundary } from "../core/ErrorBoundary";
import { messageOf } from "../core/error";
import { PortalContainer } from "../core/portal";
import type { Mount, Route } from "../core/session";
import type { DataSubpage, Subpage } from "../core/subpage";
import { fill } from "../core/text";
import { useMounts, useUser } from "../ha/session";
import labels from "./en.json";
import { panelNavigation } from "./navigation";
import { subpages } from "./registry";

interface ShellProps {
  mount?: Mount;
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
  const portal = useContext(PortalContainer);
  return pages.map((page) => (
    // Without a place for it, a hidden page's dialog does not stand over the page that is shown.
    <PortalContainer.Provider key={page.id} value={page === selected ? portal : null}>
      <div style={{ display: page === selected ? "contents" : "none" }}>
        <ErrorBoundary
          fallback={(error) => (
            <p role="alert">{fill(labels.pageFailed, { error: messageOf(error) })}</p>
          )}
        >
          {page.dataFiles ? (
            <LoadedPage page={page} narrow={narrow} />
          ) : (
            <page.Component narrow={narrow} />
          )}
        </ErrorBoundary>
      </div>
    </PortalContainer.Provider>
  ));
}

export function Shell({ mount, route, narrow }: ShellProps) {
  const user = useUser();
  const mounts = useMounts();
  const title = mount?.title;
  const { selected, links } = panelNavigation(subpages, mount, route, mounts, user);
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
        <p role="status">{labels.waiting}</p>
      ) : selected ? (
        <KeptPages pages={visitedPages} selected={selected} narrow={narrow} />
      ) : links.length === 0 ? (
        <p role="alert">{labels.noAccess}</p>
      ) : (
        <p role="alert">{labels.unavailable}</p>
      )}
    </div>
  );
}
