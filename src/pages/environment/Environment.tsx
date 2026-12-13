import { Check, Copy, Download, Pencil, RotateCcw } from "lucide-react";
import { useContext, useEffect, useId, useState } from "react";
import { PortalContainer } from "../../core/portal";
import type { PageProps } from "../../core/subpage";
import { useHassStore, useUser } from "../../data/hass-hooks";
import { EntityPanel } from "./EntityPanel";
import { EnvironmentList, EnvironmentTabs, type EnvironmentView } from "./EnvironmentViews";
import type { Filter } from "./entities";
import { FloorPlan, PlanZoom } from "./FloorPlan";
import { HistoryInteractions } from "./history/HistoryInteractions";
import { exportLayout, type Layout, type Marker, place, remove, withImageSize } from "./layout";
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
  // The loaded image's natural size, as the browser reported it.
  const [image, setImage] = useState<{ file: string; width: number; height: number }>();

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

  // A size that differs from the layout's is derived, never written into
  // the draft: it shows a notice, and Export saves the image's size.
  const { floorplan } = layout;
  const sized =
    image?.file === floorplan.file ? withImageSize(layout, image.width, image.height) : layout;
  const sizeNotice =
    sized === layout
      ? ""
      : `${floorplan.file} is ${sized.floorplan.width}×${sized.floorplan.height}, not the ${floorplan.width}×${floorplan.height} the layout gives.` +
        (admin ? " Export the layout to save the new size." : "");

  return {
    layout,
    exportText: () => exportLayout(sized),
    imageSize: (width: number, height: number) => setImage({ file: floorplan.file, width, height }),
    editing,
    dirty,
    notice: notice || sizeNotice,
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
      await copyLayout(editor.exportText(), portal);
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
        data-primary
        onClick={editor.toggle}
      >
        {editor.editing ? (
          <Check aria-hidden="true" size={15} />
        ) : (
          <Pencil aria-hidden="true" size={14} />
        )}
        {editor.editing ? "Done" : "Edit"}
      </button>
      {editor.editing && (
        <>
          <button
            className="panel-control"
            type="button"
            onClick={() => downloadLayout(editor.exportText())}
          >
            <Download aria-hidden="true" size={15} /> Export
          </button>
          <button className="panel-control" type="button" onClick={() => void copy()}>
            <Copy aria-hidden="true" size={15} /> Copy
          </button>
          <button
            className="panel-control"
            type="button"
            disabled={!editor.dirty}
            onClick={editor.reset}
          >
            <RotateCcw aria-hidden="true" size={15} /> Reset
          </button>
        </>
      )}
    </div>
  );
}

function FloorView({
  admin,
  narrow,
  editor,
  navigation,
  imageUrl,
  imageFailed,
  onImageError,
  store,
}: {
  admin: boolean;
  narrow: boolean;
  editor: Editor;
  navigation: ReturnType<typeof usePlanNavigation>;
  imageUrl: URL;
  imageFailed: boolean;
  onImageError: () => void;
  store: ReturnType<typeof useHassStore>;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const split = narrow ? "grid-rows-2" : "grid-rows-1 grid-cols-[minmax(0,2fr)_minmax(0,1fr)]";

  function placeAt(id: string | undefined, x: number, y: number) {
    const states = store.get()?.states;
    if (!editor.editing || !states || !id || !Object.hasOwn(states, id)) return;
    const point = navigation.pointAt(x, y);
    if (point) editor.move(id, point);
  }

  return (
    <>
      {editor.notice && (
        <p className="mb-3 text-sm text-muted" role="status">
          {editor.notice}
        </p>
      )}
      <div className={`grid min-h-0 flex-1 gap-4 ${editor.editing ? split : "grid-rows-1"}`}>
        {imageFailed ? (
          <p className="floor-plan-canvas p-5 text-sm" role="alert">
            Could not load {editor.layout.floorplan.file}.
          </p>
        ) : (
          <FloorPlan
            key={imageUrl.href}
            imageUrl={imageUrl}
            layout={editor.layout}
            onError={onImageError}
            onImageSize={editor.imageSize}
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
    </>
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
  const [failedUrl, setFailedUrl] = useState<string>();
  const imageUrl = new URL(encodeURIComponent(editor.layout.floorplan.file), folder);
  const imageFailed = failedUrl === imageUrl.href;
  const [view, setView] = useState<EnvironmentView>("floor");
  const prefix = useId();

  return (
    <HistoryInteractions>
      <section className="flex min-h-0 flex-1 flex-col">
        <h1 className="sr-only">Environment</h1>
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <EnvironmentTabs prefix={prefix} view={view} onSelect={setView} />
          {view === "floor" && (
            <div className="flex flex-wrap items-center gap-2">
              {!imageFailed && <PlanZoom navigation={navigation} />}
              {admin && <EditActions editor={editor} />}
            </div>
          )}
        </header>
        <div
          id={`${prefix}-floor-view`}
          role="tabpanel"
          aria-labelledby={`${prefix}-floor-tab`}
          hidden={view !== "floor"}
          className="flex min-h-0 flex-1 flex-col"
        >
          <FloorView
            admin={admin}
            narrow={narrow}
            editor={editor}
            navigation={navigation}
            imageUrl={imageUrl}
            imageFailed={imageFailed}
            onImageError={() => setFailedUrl(imageUrl.href)}
            store={store}
          />
        </div>
        <div
          id={`${prefix}-list-view`}
          role="tabpanel"
          aria-labelledby={`${prefix}-list-tab`}
          hidden={view !== "list"}
          className="min-h-0 flex-1 overflow-auto"
        >
          {view === "list" && <EnvironmentList layout={editor.layout} admin={admin} />}
        </div>
      </section>
    </HistoryInteractions>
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
