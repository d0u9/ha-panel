import { useContext, useEffect, useState } from "react";
import { PortalContainer } from "../../core/portal";
import type { PageProps } from "../../core/subpage";
import { useHassStore, useUser } from "../../data/hass-hooks";
import { EntityPanel } from "./EntityPanel";
import type { Filter } from "./entities";
import { FloorPlan, PlanZoom } from "./FloorPlan";
import { exportLayout, type Layout, type Marker, place, remove } from "./layout";
import { copyLayout, downloadLayout } from "./transfer";
import { usePlanNavigation } from "./usePlanNavigation";

function useDirtyWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

function useDraft(loaded: Layout, admin: boolean) {
  const [draft, setDraft] = useState<Layout>();
  const [editMode, setEditMode] = useState(false);
  const [selected, select] = useState<string>();
  const [notice, setNotice] = useState("");

  const layout = (admin && draft) || loaded;
  const editing = admin && editMode;
  const dirty = admin && draft !== undefined && exportLayout(draft) !== exportLayout(loaded);
  useDirtyWarning(dirty);

  useEffect(() => {
    if (admin) return;
    setEditMode(false);
    setDraft(undefined);
    select(undefined);
    setNotice("");
  }, [admin]);

  function reset() {
    setDraft(undefined);
    select(undefined);
    setNotice("");
  }

  function move(id: string, point: Marker) {
    if (!editing) return;
    setDraft((current) => place(current ?? loaded, id, point));
    setNotice("");
  }

  function removeMarker(id: string) {
    if (!editing) return;
    setDraft((current) => remove(current ?? loaded, id));
    select((current) => (current === id ? undefined : current));
    setNotice("");
  }

  return {
    layout,
    editing,
    dirty,
    notice,
    setNotice,
    selected,
    select,
    move,
    remove: removeMarker,
    reset,
    toggle: () => setEditMode(!editMode),
  };
}

type Editor = ReturnType<typeof useDraft>;

function EditActions({ editor }: { editor: Editor }) {
  const portal = useContext(PortalContainer);
  async function copy() {
    try {
      await copyLayout(exportLayout(editor.layout), portal);
      editor.setNotice("Copied.");
    } catch {
      editor.setNotice("Could not copy. Use Export to download the layout.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        className="panel-control"
        type="button"
        aria-pressed={editor.editing}
        onClick={editor.toggle}
      >
        {editor.editing ? "Done" : "Edit"}
      </button>
      {editor.editing && (
        <>
          <button
            className="panel-control"
            type="button"
            onClick={() => downloadLayout(exportLayout(editor.layout))}
          >
            Export
          </button>
          <button className="panel-control" type="button" onClick={() => void copy()}>
            Copy
          </button>
          <button
            className="panel-control"
            type="button"
            disabled={!editor.dirty}
            onClick={editor.reset}
          >
            Reset
          </button>
        </>
      )}
    </div>
  );
}

function EnvironmentWorkspace({
  loaded,
  folder,
  narrow,
}: {
  loaded: Layout;
  folder: URL;
  narrow: boolean;
}) {
  const admin = useUser()?.is_admin === true;
  const store = useHassStore();
  const editor = useDraft(loaded, admin);
  const navigation = usePlanNavigation();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [failedUrl, setFailedUrl] = useState<string>();
  const imageUrl = new URL(encodeURIComponent(editor.layout.floorplan), folder);
  const imageFailed = failedUrl === imageUrl.href;
  const split = narrow ? "grid-rows-2" : "grid-rows-1 grid-cols-[minmax(0,2fr)_minmax(0,1fr)]";

  function placeAt(id: string | undefined, x: number, y: number) {
    const states = store.get()?.states;
    if (!editor.editing || !states || !id || !Object.hasOwn(states, id)) return;
    const point = navigation.pointAt(x, y);
    if (point) editor.move(id, point);
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Environment</h1>
        <div className="flex flex-wrap items-center gap-2">
          {!imageFailed && <PlanZoom navigation={navigation} />}
          {admin && <EditActions editor={editor} />}
        </div>
      </header>
      {editor.notice && <p role="status">{editor.notice}</p>}
      <div className={`grid min-h-0 flex-1 gap-4 ${editor.editing ? split : "grid-rows-1"}`}>
        {imageFailed ? (
          <p role="alert">Could not load {editor.layout.floorplan}.</p>
        ) : (
          <FloorPlan
            key={imageUrl.href}
            imageUrl={imageUrl}
            markers={editor.layout.markers}
            onError={() => setFailedUrl(imageUrl.href)}
            navigation={navigation}
            admin={admin}
            editing={editor.editing}
            selected={editor.selected}
            select={editor.select}
            placeAt={placeAt}
            move={editor.move}
            remove={editor.remove}
          />
        )}
        {editor.editing && (
          <EntityPanel
            layout={editor.layout}
            query={query}
            filter={filter}
            selected={editor.selected}
            onQuery={setQuery}
            onFilter={setFilter}
            onSelect={editor.select}
            onRemove={editor.remove}
          />
        )}
      </div>
    </section>
  );
}

export function Environment({ data, narrow }: PageProps<Layout>) {
  switch (data.status) {
    case "loading":
      return <p role="status">Loading…</p>;
    case "error":
      return <p role="alert">{data.message}</p>;
    case "ready":
      return (
        <EnvironmentWorkspace
          key={data.folder.href}
          loaded={data.value}
          folder={data.folder}
          narrow={narrow}
        />
      );
  }
}
