import { useEffect, useState } from "react";
import type { PageData, Subpage } from "../core/subpage";
import { loadPageData } from "../data/load";
import { subpages } from "./registry";

export interface Panel {
  config?: Record<string, { data?: string } | undefined>;
}

export interface Route {
  prefix: string;
  path: string;
}

interface ShellProps {
  panel?: Panel;
  route?: Route;
  narrow: boolean;
}

const loading: PageData<never> = { status: "loading" };

function usePageData(page: Subpage<unknown>, folder: string | undefined) {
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

function Page({
  page,
  folder,
  narrow,
}: {
  page: Subpage<unknown>;
  folder?: string;
  narrow: boolean;
}) {
  const data = usePageData(page, folder);
  return <page.Component data={data} narrow={narrow} />;
}

export function Shell({ panel, narrow }: ShellProps) {
  const selected = subpages[0];
  return (
    <div className="flex h-full flex-col p-4">
      <nav aria-label="My Home">
        {subpages.map(({ id, title }) => (
          <span key={id}>{title}</span>
        ))}
      </nav>
      {selected && (
        <Page page={selected} folder={panel?.config?.[selected.id]?.data} narrow={narrow} />
      )}
    </div>
  );
}
