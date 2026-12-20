import { useEffect, useState } from "react";
import { useEntityExists } from "../../../data/hass-hooks";
import type { Point } from "../layout/geometry";
import type { Layout, PlanImage } from "../layout/model";
import { markerById, sameLayout, withImageSize } from "../layout/model";
import { moveMarker, removeMarker, removeMember } from "../layout/operations";
import { cancelGesture, change, type Edit, history, redo, undo } from "./history";

export function warnBeforeUnload(pending: boolean) {
  if (!pending) return;
  function warn(event: BeforeUnloadEvent) {
    event.preventDefault();
    event.returnValue = true;
  }
  window.addEventListener("beforeunload", warn);
  return () => window.removeEventListener("beforeunload", warn);
}

function useImage(layout: Layout, admin: boolean) {
  const [image, setImage] = useState<PlanImage>();
  const { file, width, height } = layout.image;
  const sized = image?.file === file ? withImageSize(layout, image.width, image.height) : layout;
  const sizeNotice =
    sized === layout
      ? ""
      : `${file} is ${sized.image.width}×${sized.image.height}, not the ${width}×${height} the layout gives.` +
        (admin ? " Save the layout to update the size." : "");
  return {
    sized,
    sizeNotice,
    imageSize: (width: number, height: number) => setImage({ file, width, height }),
  };
}

export interface LayoutVersion {
  layout: Layout;
  version?: string;
}

export function updateDraft(
  current: LayoutVersion & { draft: ReturnType<typeof history> },
  latest: LayoutVersion,
) {
  if (current.version === latest.version && sameLayout(current.layout, latest.layout))
    return current;
  return sameLayout(current.layout, current.draft.present)
    ? { ...latest, draft: history(latest.layout) }
    : current;
}

function useDraft(loaded: LayoutVersion, admin: boolean) {
  const [state, setState] = useState(() => ({ ...loaded, draft: history(loaded.layout) }));
  useEffect(() => {
    setState((current) =>
      admin ? updateDraft(current, loaded) : { ...loaded, draft: history(loaded.layout) },
    );
  }, [loaded.layout, loaded.version, admin]);
  return {
    state,
    setDraft: (action: (current: ReturnType<typeof history>) => ReturnType<typeof history>) =>
      setState((current) => ({ ...current, draft: action(current.draft) })),
    reset: (latest: LayoutVersion) => setState({ ...latest, draft: history(latest.layout) }),
    saved: (submitted: Layout, saved: LayoutVersion) =>
      setState((current) => ({
        ...saved,
        draft: sameLayout(current.draft.present, submitted) ? history(saved.layout) : current.draft,
      })),
  };
}

export function useLayoutEditor(loaded: LayoutVersion, admin: boolean) {
  const entityExists = useEntityExists();
  const draft = useDraft(loaded, admin);
  const { state, setDraft } = draft;
  const [mode, setMode] = useState(false);
  const [notice, setNotice] = useState("");
  const editing = admin && mode;
  const layout = admin ? state.draft.present : loaded.layout;
  const selection = useSelection(layout);
  const { sized, sizeNotice, imageSize } = useImage(layout, admin);
  const dirty = admin && !sameLayout(sized, state.layout);
  const copyStatus = useCopyStatus(sized, dirty, state.layout, admin);

  function clear() {
    selection.clear();
    setNotice("");
  }
  function navigate(action: typeof undo) {
    setDraft(action);
    clear();
  }
  function edit(operation: Edit, gesture?: object) {
    if (!editing) return;
    setDraft((current) => change(current, operation, gesture));
    setNotice("");
    selection.cancelSplit();
  }
  function loadLatest(latest: LayoutVersion) {
    draft.reset(latest);
    clear();
  }
  return {
    layout,
    editing,
    dirty,
    ...copyStatus,
    sized,
    imageSize,
    version: state.version,
    conflict: dirty && state.version !== loaded.version,
    notice: [notice, sizeNotice].filter(Boolean).join(" "),
    setNotice,
    ...selection,
    edit,
    saved: draft.saved,
    loadLatest,
    cancel: (gesture: object) => setDraft((current) => cancelGesture(current, gesture)),
    editEntity: (id: string, operation: Edit) =>
      editing && applyEntityEdit(entityExists, id, operation, edit, setNotice),
    move: (id: string, position: Point, gesture?: object) =>
      edit((l) => moveMarker(l, id, position), gesture),
    remove: (id: string) => {
      edit((l) => removeMarker(l, id));
      clear();
    },
    removeMember: (id: string) => {
      edit((l) => removeMember(l, id));
      selection.clearMember();
    },
    reset: () => loadLatest(loaded),
    toggle: () => {
      setMode(!mode);
      clear();
    },
    canUndo: state.draft.past.length > 0,
    canRedo: state.draft.future.length > 0,
    undo: () => navigate(undo),
    redo: () => navigate(redo),
  };
}

export type Editor = ReturnType<typeof useLayoutEditor>;

function useSelection(layout: Layout) {
  const [selected, select] = useState<string>();
  const [entity, pick] = useState<string>();
  const [splitting, split] = useState<string>();
  function clear() {
    select(undefined);
    pick(undefined);
    split(undefined);
  }
  return {
    clear,
    clearMember: () => pick(undefined),
    cancelSplit: () => split(undefined),
    selected,
    marker: selected ? markerById(layout, selected) : undefined,

    select: (id?: string) => {
      clear();
      select(id);
    },
    entity,
    pick: (id: string) => {
      split(undefined);
      pick(id);
    },
    splitting,
    split: (member: string) => {
      pick(undefined);
      split(member);
    },
  };
}

export function needsCopy(layout: Layout, dirty: boolean, saved?: Layout) {
  return dirty && (!saved || !sameLayout(saved, layout));
}

function useCopyStatus(layout: Layout, dirty: boolean, loaded: Layout, admin: boolean) {
  const [saved, setSaved] = useState<Layout>();
  useEffect(() => {
    setSaved(undefined);
  }, [loaded, admin]);
  const pending = needsCopy(layout, dirty, saved);
  useEffect(() => warnBeforeUnload(pending), [pending]);
  return { pending, markCopied: () => setSaved(layout) };
}

// Resolve existence at the time of the action. A selected row can disappear
// while the inspector stays open. Removal must still work for missing members.
export function applyEntityEdit(
  entityExists: ReturnType<typeof useEntityExists>,
  id: string,
  operation: Edit,
  edit: (operation: Edit) => void,
  notice: (message: string) => void,
) {
  if (!entityExists(id)) {
    notice("Entity no longer available. Select a replacement.");
    return false;
  }
  edit(operation);
  return true;
}
