import { type Layout, sameLayout } from "../layout/model";

export type Edit = (layout: Layout) => Layout;

export function history(present: Layout) {
  return {
    past: [] as Layout[],
    present,
    future: [] as Layout[],
    gesture: undefined as { id: object; future: Layout[] } | undefined,
  };
}

type History = ReturnType<typeof history>;

export function change(state: History, edit: Edit, gesture?: object): History {
  const present = edit(state.present);
  if (sameLayout(state.present, present)) return state;
  const continuing = state.gesture && state.gesture.id === gesture ? state.gesture : undefined;
  const past = continuing ? state.past : [...state.past, state.present];
  const previous = past.at(-1);
  if (continuing && previous && sameLayout(previous, present))
    return cancelGesture(state, continuing.id);
  return {
    past,
    present,
    future: [],
    gesture: continuing ?? (gesture && { id: gesture, future: state.future }),
  };
}

export function undo({ past, present, future }: History): History {
  const previous = past.at(-1);
  return previous
    ? {
        past: past.slice(0, -1),
        present: previous,
        future: [...future, present],
        gesture: undefined,
      }
    : { past, present, future, gesture: undefined };
}

export function redo({ past, present, future }: History): History {
  const next = future.at(-1);
  return next
    ? { past: [...past, present], present: next, future: future.slice(0, -1), gesture: undefined }
    : { past, present, future, gesture: undefined };
}

export function cancelGesture(state: History, id: object): History {
  const previous = state.past.at(-1);
  if (state.gesture?.id !== id || !previous) return state;
  return {
    present: previous,
    past: state.past.slice(0, -1),
    future: state.gesture.future,
    gesture: undefined,
  };
}
