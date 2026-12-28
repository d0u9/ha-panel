import { useRef, useState } from "react";
import { usePanelData, usePanelFileAccess } from "../backend/panel-data";
import { messageOf } from "../core/error";
import { isRecord, isTexts } from "../core/record";
import type { DataSource, PageData } from "../core/subpage";

const file = "table-views.json";

type SaveFile = ReturnType<typeof usePanelFileAccess>["save"];
type Views = { columns: Readonly<Record<string, readonly string[]>> };

export const viewsSource: DataSource<Views> = {
  id: "views",
  dataFiles: [file],
  validate(files) {
    const views = files[file];
    if (
      !isRecord(views) ||
      !isRecord(views.columns) ||
      !Object.values(views.columns).every(isTexts)
    )
      throw new Error("Invalid table columns.");
    return views as Views;
  },
};

/** Save the columns of a table; returns whether the saved ones can be read now and so replace the own choice. */
export async function storeColumns(
  { reload, save }: { reload: () => Promise<PageData<Views>>; save: SaveFile },
  table: string,
  columns: readonly string[],
  saveFailed: string,
) {
  const latest = await reload();
  if (latest.status !== "ready") throw new Error(saveFailed);
  const version = latest.versions?.[file];
  // The local preview has nowhere to save.
  if (!version) return false;
  const views = { columns: { ...latest.value.columns, [table]: columns } };
  await save(latest.folder, file, JSON.stringify(views), version);
  return (await reload()).status === "ready";
}

/**
 * The columns administrators chose for a table, the same for all of them. A choice shows at once and is
 * saved right away, one after the other; when that fails the saved columns come back with the reason.
 */
export function useColumns(table: string, defaults: readonly string[], saveFailed: string) {
  const { data, reload } = usePanelData(viewsSource);
  const access = usePanelFileAccess();
  const [chosen, setChosen] = useState<readonly string[]>();
  const [error, setError] = useState("");
  const queue = useRef(Promise.resolve());
  const saved = data.status === "ready" ? data.value.columns[table] : undefined;

  async function save(columns: readonly string[]) {
    // From here the saved columns count, also those another administrator saves; a later choice stays.
    const settle = () => setChosen((current) => (current === columns ? undefined : current));
    try {
      if (await storeColumns({ reload, save: access.save }, table, columns, saveFailed)) settle();
    } catch (reason) {
      settle();
      setError(messageOf(reason, saveFailed));
    }
  }

  return {
    columns: chosen ?? saved ?? defaults,
    error,
    choose(columns: readonly string[]) {
      setChosen(columns);
      setError("");
      queue.current = queue.current.then(() => save(columns));
    },
  };
}
