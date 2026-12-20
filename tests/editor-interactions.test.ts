import { type ChangeEvent, createElement, type KeyboardEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import home from "../contracts/homedash/layout/valid/home.json";
import { exportLayout, validate } from "../src/pages/environment/adapters/homedash";
import {
  cancelGesture,
  change,
  history,
  redo,
  undo,
} from "../src/pages/environment/editor/history";
import { useNameInput } from "../src/pages/environment/editor/MarkerInspector";
import { reloadLayout, saveLayout } from "../src/pages/environment/editor/Toolbar";
import {
  type LayoutVersion,
  needsCopy,
  updateDraft,
  warnBeforeUnload,
} from "../src/pages/environment/editor/useLayoutEditor";
import { type Layout, sameLayout } from "../src/pages/environment/layout/model";
import { renameMarker } from "../src/pages/environment/layout/operations";

const loaded = validate(home);
const marker = loaded.markers[1];
const draft = renameMarker(loaded, marker.id, "Study");

function nameField(start = history(loaded)) {
  let state = start;
  let input: ReturnType<typeof useNameInput> | undefined;
  function Harness() {
    input = useNameInput(marker, {
      edit: (operation, gesture) => {
        state = change(state, operation, gesture);
      },
      cancel: (gesture) => {
        state = cancelGesture(state, gesture);
      },
    });
    return null;
  }
  renderToStaticMarkup(createElement(Harness));
  if (!input) throw new Error("Name field did not mount.");
  const field = input;
  field.onFocus();
  return {
    state: () => state,
    type: (value: string) =>
      field.onChange({ currentTarget: { value } } as ChangeEvent<HTMLInputElement>),
    escape: () =>
      field.onKeyDown({
        key: "Escape",
        nativeEvent: { isComposing: false },
        currentTarget: { blur: vi.fn() },
      } as unknown as KeyboardEvent<HTMLInputElement>),
  };
}

it("exports the typed name without a blur event and undoes the entire input once", () => {
  const field = nameField();
  field.type("Stu");
  field.type("Study");
  const state = field.state();
  expect(exportLayout(state.present)).toBe(exportLayout(draft));
  expect(undo(state).present).toBe(loaded);
  expect(redo(undo(state)).present).toBe(state.present);
});

it("Escape cancels only the current input and restores redo", () => {
  const start = undo(change(history(loaded), () => draft));
  const field = nameField(start);
  field.type("Temporary");
  field.escape();
  expect(field.state().present).toBe(loaded);
  expect(redo(field.state()).present).toBe(draft);
});

afterEach(() => vi.unstubAllGlobals());

function exportSession() {
  const target = new EventTarget();
  vi.stubGlobal("window", target);
  let saved: Layout | undefined;
  const editor = {
    sized: draft,
    setNotice: vi.fn(),
    markCopied: () => {
      saved = draft;
    },
  };
  function warned(layout = draft) {
    const event = new Event("beforeunload", { cancelable: true });
    const remove = warnBeforeUnload(needsCopy(layout, !sameLayout(layout, loaded), saved));
    target.dispatchEvent(event);
    remove?.();
    expect(target.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    return event.defaultPrevented;
  }
  return { editor, warned };
}

it("keeps the leave warning when a browser accepts a download request without saving", async () => {
  const { editor, warned } = exportSession();
  const click = vi.fn();
  vi.stubGlobal("document", { createElement: () => ({ click }) });
  await saveLayout(editor, false, null);
  expect(click).toHaveBeenCalledOnce();
  expect(warned()).toBe(true);
  expect(warned(loaded)).toBe(false);
});

it("keeps the warning until the clipboard confirms exactly the copied draft", async () => {
  const { editor, warned } = exportSession();
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const pending = saveLayout(editor, true, null);
  expect(warned()).toBe(true);
  expect(writeText).toHaveBeenCalledWith(exportLayout(draft));
  await pending;
  expect(warned()).toBe(false);
  expect(warned(renameMarker(draft, marker.id, "Other"))).toBe(true);
});

it("keeps the warning after a rejected copy", async () => {
  const { editor, warned } = exportSession();
  vi.stubGlobal("navigator", {
    clipboard: { writeText: vi.fn().mockRejectedValue(new Error("Denied")) },
  });
  await saveLayout(editor, true, null);
  expect(warned()).toBe(true);
  expect(editor.setNotice).toHaveBeenCalledWith(expect.stringContaining("Could not copy"));
});

it("retains a dirty draft and its original revision after another viewer saves", () => {
  const base = validate(home);
  const local = { ...base, markers: base.markers.slice(1) };
  const latest = { layout: { ...base, markers: [] }, version: '"new"' };
  const current = { layout: base, version: '"old"', draft: history(local) };
  expect(updateDraft(current, latest)).toBe(current);
  expect(updateDraft({ ...current, draft: history(base) }, latest)).toEqual({
    ...latest,
    draft: history(latest.layout),
  });
});

it("confirms discarding the current draft only after the reload finishes", async () => {
  let resolve!: (value: LayoutVersion) => void;
  const promise = new Promise<LayoutVersion>((complete) => {
    resolve = complete;
  });
  let current = draft;
  const confirm = vi.fn(() => false);
  vi.stubGlobal("window", { confirm });
  const editor = {
    loadLatest: vi.fn((next: LayoutVersion) => {
      current = next.layout;
    }),
  };
  const request = reloadLayout(editor, () => promise);
  expect(confirm).not.toHaveBeenCalled();
  const newer = renameMarker(current, marker.id, "Newer edit");
  current = newer;
  resolve({ layout: loaded, version: '"latest"' });
  await expect(request).resolves.toBe(false);
  expect(confirm).toHaveBeenCalledOnce();
  expect(editor.loadLatest).not.toHaveBeenCalled();
  expect(current).toBe(newer);

  confirm.mockReturnValue(true);
  await expect(reloadLayout(editor, () => promise)).resolves.toBe(true);
  expect(current).toBe(loaded);
});
