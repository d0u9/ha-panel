import { Check, Copy, Download, Pencil, Redo2, RotateCcw, Undo2 } from "lucide-react";
import { useContext } from "react";
import { PortalContainer } from "../../../core/portal";
import { copyLayout, downloadLayout, prepareExport } from "../transfer";
import type { Editor } from "./useLayoutEditor";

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

export function EditActions({ editor }: { editor: Editor }) {
  const portal = useContext(PortalContainer);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="panel-control"
        aria-pressed={editor.editing}
        title={editor.pending ? "Changes without a confirmed copy" : undefined}
        data-primary
        onClick={editor.toggle}
      >
        {editor.editing ? <Check size={15} /> : <Pencil size={15} />}
        {editor.editing ? "Done" : "Edit"}
        {editor.pending && (
          <span role="img" aria-label="Changes without a confirmed copy">
            •
          </span>
        )}
      </button>
      {editor.editing && (
        <>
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
