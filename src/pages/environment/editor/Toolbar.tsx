import { Copy, Download, Pencil, Redo2, RotateCcw, Save, Undo2 } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { PortalContainer } from "../../../core/portal";
import { type Layout, sameLayout } from "../layout/model";
import { copyLayout, downloadLayout, prepareExport } from "../transfer";
import labels from "./en.json";
import type { Editor, LayoutVersion } from "./useLayoutEditor";

export async function saveLayout(
  editor: Pick<Editor, "sized" | "setNotice" | "markCopied">,
  copy: boolean,
  portal: HTMLElement | null,
) {
  const output = prepareExport(editor.sized);
  if (output.text === undefined) return editor.setNotice(output.error);
  try {
    if (!copy) {
      downloadLayout(output.text);
      editor.setNotice("Download requested. Check the file before leaving.");
      return;
    }
    await copyLayout(output.text, portal);
    editor.markCopied();
    editor.setNotice("Copied.");
  } catch {
    editor.setNotice(
      copy ? "Could not copy. Use Export to download the layout." : "Could not download. Use Copy.",
    );
  }
}

export async function reloadLayout(
  editor: Pick<Editor, "loadLatest">,
  reload: () => Promise<LayoutVersion>,
) {
  const latest = await reload();
  if (!window.confirm(labels.confirmLoadLatest)) return false;
  editor.loadLatest(latest);
  return true;
}

function PersistenceActions({
  editor,
  save,
  reload,
}: {
  editor: Editor;
  save: (layout: Layout, version: string) => Promise<string>;
  reload: () => Promise<LayoutVersion>;
}) {
  const latest = useRef(editor);
  latest.current = editor;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function commit() {
    if (!editor.dirty) {
      editor.toggle();
      return;
    }
    if (!editor.version) return;
    setBusy(true);
    setFailed(false);
    try {
      const version = await save(editor.sized, editor.version);
      const unchanged = sameLayout(latest.current.sized, editor.sized);
      editor.saved(editor.layout, { layout: editor.sized, version });
      if (unchanged) latest.current.toggle();
      editor.setNotice(unchanged ? labels.saved : labels.savedEarlier);
      void reload().catch(() => editor.setNotice(labels.refreshFailed));
    } catch (error) {
      setFailed(true);
      editor.setNotice(error instanceof Error ? error.message : labels.saveFailed);
    } finally {
      setBusy(false);
    }
  }
  async function loadLatest() {
    setBusy(true);
    try {
      if (await reloadLayout(editor, reload)) setFailed(false);
    } catch {
      editor.setNotice(labels.loadFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="panel-control"
        data-primary
        disabled={busy || (editor.dirty && !editor.version)}
        onClick={() => void commit()}
      >
        <Save size={15} /> {labels.save}
        {editor.pending && (
          <span role="img" aria-label="Changes without a confirmed copy">
            •
          </span>
        )}
      </button>
      {(editor.conflict || failed) && (
        <button
          type="button"
          className="panel-control"
          disabled={busy}
          onClick={() => void loadLatest()}
        >
          {labels.loadLatest}
        </button>
      )}
    </>
  );
}

export function EditActions({
  editor,
  save,
  reload,
}: {
  editor: Editor;
  save: (layout: Layout, version: string) => Promise<string>;
  reload: () => Promise<LayoutVersion>;
}) {
  const portal = useContext(PortalContainer);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!editor.editing && (
        <button type="button" className="panel-control" data-primary onClick={editor.toggle}>
          <Pencil size={15} /> Edit
        </button>
      )}
      {editor.editing && (
        <>
          <PersistenceActions editor={editor} save={save} reload={reload} />
          <button
            type="button"
            className="panel-control"
            aria-label="Undo"
            title="Undo"
            disabled={!editor.canUndo}
            onClick={editor.undo}
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            className="panel-control"
            aria-label="Redo"
            title="Redo"
            disabled={!editor.canRedo}
            onClick={editor.redo}
          >
            <Redo2 size={15} />
          </button>
          <button
            type="button"
            className="panel-control"
            onClick={() => void saveLayout(editor, false, portal)}
          >
            <Download size={15} />
            Export
          </button>
          <button
            type="button"
            className="panel-control"
            onClick={() => void saveLayout(editor, true, portal)}
          >
            <Copy size={15} />
            Copy
          </button>
          <button
            type="button"
            className="panel-control"
            disabled={!editor.dirty && !editor.canRedo && !editor.canUndo}
            onClick={editor.reset}
          >
            <RotateCcw size={15} />
            Reset
          </button>
        </>
      )}
    </div>
  );
}
