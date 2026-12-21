import { RotateCcw, Save } from "lucide-react";
import labels from "./en.json";

/**
 * The one Save and Discard pair of every editing page. It leads the page's action row: Save is the
 * primary button and marks unsaved changes; Discard returns the draft to the saved version.
 */
export function SaveActions({
  dirty,
  saveDisabled,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  saveDisabled: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  return (
    <>
      <button
        type="button"
        className="panel-control"
        data-primary
        disabled={saveDisabled}
        onClick={onSave}
      >
        <Save size={15} /> {labels.save}
        {dirty && (
          <span role="img" aria-label={labels.unsaved}>
            •
          </span>
        )}
      </button>
      <button type="button" className="panel-control" disabled={!dirty} onClick={onDiscard}>
        <RotateCcw size={15} /> {labels.discard}
      </button>
    </>
  );
}
