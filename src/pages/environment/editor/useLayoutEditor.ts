import { useEffect, useState } from "react";
import { useHassStore } from "../../../data/hass-hooks";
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
        (admin ? " Export the layout to save the new size." : "");
  return {
    sized,
    sizeNotice,
    imageSize: (width: number, height: number) => setImage({ file, width, height }),
  };
}

export function useLayoutEditor(loaded: Layout, admin: boolean) {
  const store = useHassStore();
  const [state, setState] = useState(() => history(loaded));
  const [mode, setMode] = useState(false);
  const [notice, setNotice] = useState("");
  const editing = admin && mode;
  const layout = admin ? state.present : loaded;
  const selection = useSelection(layout);
  const dirty = !sameLayout(layout, loaded);
  const { sized, sizeNotice, imageSize } = useImage(layout, admin);
  const copyStatus = useCopyStatus(layout, dirty, loaded, admin);

  function clear() {
    selection.clear();
    setNotice("");
  }

  useEffect(() => {
    setState(history(loaded));
    setMode(false);
    clear();
  }, [loaded, admin]);

  function navigate(action: typeof undo) {
    setState(action);
    clear();
  }

  function edit(operation: Edit, gesture?: object) {
    if (!editing) return;
    setState((current) => change(current, operation, gesture));
    setNotice("");
    selection.cancelSplit();
  }

  return {
    layout,
    editing,
    dirty,
    ...copyStatus,
    sized,
    imageSize,
    notice: [notice, sizeNotice].filter(Boolean).join(" "),
    setNotice,
    ...selection,
    edit,
    cancel: (gesture: object) => setState((current) => cancelGesture(current, gesture)),
    editEntity: (id: string, operation: Edit) =>
      editing && applyEntityEdit(store, id, operation, edit, setNotice),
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
    reset: () => navigate(() => history(loaded)),
    toggle: () => {
      setMode(!mode);
      clear();
    },
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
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
  store: ReturnType<typeof useHassStore>,
  id: string,
  operation: Edit,
  edit: (operation: Edit) => void,
  notice: (message: string) => void,
) {
  const states = store.get()?.states;
  if (!states || !Object.hasOwn(states, id)) {
    notice("Entity no longer available. Select a replacement.");
    return false;
  }
  edit(operation);
  return true;
}
