import { referenceKey } from "../../data/entity-policy";
import type { EntityPolicyEditor } from "../../data/use-entity-policy";
import text from "./en.json";
import { type EntityRow, unresolvedRules } from "./model";

export function Unresolved({
  rows,
  editor,
  selection,
}: {
  rows: readonly EntityRow[];
  editor: EntityPolicyEditor;
  selection: readonly EntityRow[];
}) {
  const unresolved = unresolvedRules(editor.rules, rows);
  return (
    unresolved.length > 0 && (
      <section className="grid gap-2 border-t border-divider p-4">
        <h2 className="text-base font-semibold">{text.unresolved}</h2>
        {unresolved.map((rule) => (
          <div key={referenceKey(rule.ref)} className="flex flex-wrap gap-2 items-center">
            <span>{referenceKey(rule.ref)}</span>
            <button
              type="button"
              className="panel-control"
              onClick={() => editor.change([rule.ref], () => ({ ref: rule.ref }))}
            >
              {text.remove}
            </button>
            <button
              type="button"
              className="panel-control"
              disabled={
                selection.length !== 1 ||
                editor.rules.some(
                  (existing) =>
                    referenceKey(existing.ref) === referenceKey(selection[0]?.ref ?? rule.ref),
                ) ||
                (!!rule.settings &&
                  (!selection[0]?.entry ||
                    (!!rule.settings.new_entity_id && selection[0].ref.domain !== rule.ref.domain)))
              }
              onClick={() =>
                editor.change([rule.ref, selection[0].ref], (current) =>
                  referenceKey(current.ref) === referenceKey(rule.ref)
                    ? { ref: current.ref }
                    : { ...rule, ref: current.ref },
                )
              }
            >
              {text.reassign}
            </button>
          </div>
        ))}
      </section>
    )
  );
}
