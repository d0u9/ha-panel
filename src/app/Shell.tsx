import { House } from "lucide-react";
import { useEffect, useState } from "react";
import type { Panel, Route } from "../core/panel";
import type { DataSubpage, PageData } from "../core/subpage";
import { usePanels, useUser } from "../data/hass-hooks";
import { loadPageData } from "../data/load";
import { panelNavigation } from "./navigation";
import { subpages } from "./registry";

interface ShellProps {
  panel?: Panel;
  route?: Route;
  narrow: boolean;
}

const loading: PageData<never> = { status: "loading" };

function usePageData(page: DataSubpage<unknown>, folder: string | undefined) {
  const [result, setResult] = useState<{ folder?: string; data: PageData<unknown> }>();

  useEffect(() => {
    const request = new AbortController();
    void loadPageData(page, folder, (input, init) =>
      fetch(input, { ...init, signal: request.signal }),
    ).then((data) => {
      if (!request.signal.aborted) setResult({ folder, data });
    });
    return () => request.abort();
  }, [page, folder]);

  return result && result.folder === folder ? result.data : loading;
}

function LoadedPage({
  page,
  folder,
  narrow,
}: {
  page: DataSubpage<unknown>;
  folder?: string;
  narrow: boolean;
}) {
  const data = usePageData(page, folder);
  return <page.Component data={data} narrow={narrow} />;
}

export function Shell({ panel, route, narrow }: ShellProps) {
  const user = useUser();
  const panels = usePanels();
  const { selected, links } = panelNavigation(
    subpages,
    panel,
    route,
    panels,
    user?.is_admin === true,
  );

  return (
    <div className="panel-shell">
      <nav className="panel-navigation" aria-label="My Home">
        <span className="inline-flex items-center gap-2 font-semibold">
          <House aria-hidden="true" size={17} /> My Home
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
        <LoadedPage
          key={selected.id}
          page={selected}
          folder={panel?.config?.[selected.id]?.data}
          narrow={narrow}
        />
      ) : selected ? (
        <selected.Component narrow={narrow} />
      ) : (
        <p role="alert">This page is unavailable.</p>
      )}
    </div>
  );
}
