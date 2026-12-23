import { Download, Pencil, Redo2, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { messageOf } from "../../../core/error";
import { useLogger } from "../../../core/log";
import { SaveActions } from "../../../theme/SaveActions";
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

interface Persistence {
  editor: Editor;
  save: (layout: Layout, version: string) => Promise<string>;
  reload: () => Promise<LayoutVersion>;
}

/** Saving the draft and loading the saved layout, one at a time. */
function usePersistence({ editor, save, reload }: Persistence) {
  const logger = useLogger();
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
      void reload().catch((error: unknown) => {
        logger.warning("Layout not reloaded after saving", { error: messageOf(error) });
        editor.setNotice(labels.refreshFailed);
      });
    } catch (error) {
      setFailed(true);
      editor.setNotice(messageOf(error, labels.saveFailed));
    } finally {
      setBusy(false);
    }
  }
  async function loadLatest() {
    setBusy(true);
    try {
      if (await reloadLayout(editor, reload)) setFailed(false);
    } catch (error) {
      logger.warning("Latest layout not loaded", { error: messageOf(error) });
      editor.setNotice(labels.loadFailed);
    } finally {
      setBusy(false);
    }
  }
  return { busy, failed, commit, loadLatest };
}

function PersistenceActions(props: Persistence) {
  const { editor } = props;
  const { busy, failed, commit, loadLatest } = usePersistence(props);
  return (
    <>
      <SaveActions
        dirty={editor.dirty}
        saveDisabled={busy || (editor.dirty && !editor.version)}
        onSave={() => void commit()}
        onDiscard={editor.reset}
      />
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
      editor.setNotice(messageOf(error, labels.exportFailed));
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
          <Pencil size={15} /> {labels.edit}
        </button>
      )}
      {editor.editing && (
        <>
          <PersistenceActions editor={editor} save={save} reload={reload} />
          <button
            type="button"
            className="panel-control"
            aria-label={labels.undo}
            title={labels.undo}
            disabled={!editor.canUndo}
            onClick={editor.undo}
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            className="panel-control"
            aria-label={labels.redo}
            title={labels.redo}
            disabled={!editor.canRedo}
            onClick={editor.redo}
          >
            <Redo2 size={15} />
          </button>
          <ExportAction editor={editor} exportSection={exportSection} />
        </>
      )}
    </div>
  );
}
