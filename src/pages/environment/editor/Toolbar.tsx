import { Download, Pencil, Redo2, RotateCcw, Save, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { type Layout, sameLayout } from "../layout/model";
import labels from "./en.json";
import type { Editor, LayoutVersion } from "./useLayoutEditor";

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
        {editor.dirty && (
          <span role="img" aria-label={labels.unsaved}>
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

function ExportAction({
  editor,
  exportSection,
}: {
  editor: Editor;
  exportSection: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      await exportSection();
      editor.setNotice(labels.exported);
    } catch (error) {
      editor.setNotice(error instanceof Error ? error.message : labels.exportFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className="panel-control"
      title={editor.dirty ? labels.saveBeforeExport : labels.exportHint}
      disabled={busy || editor.dirty}
      onClick={() => void run()}
    >
      <Download size={15} />
      {labels.export}
    </button>
  );
}

export function EditActions({
  editor,
  save,
  reload,
  exportSection,
}: {
  editor: Editor;
  save: (layout: Layout, version: string) => Promise<string>;
  reload: () => Promise<LayoutVersion>;
  exportSection: () => Promise<void>;
}) {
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
          <ExportAction editor={editor} exportSection={exportSection} />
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
