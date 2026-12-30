import { domainOf, type EntityRules, settingsOf } from "../../data/entity-policy";
import type { EntityPolicyEditor } from "../../data/use-entity-policy";
import text from "./en.json";
import { type EntityRow, unresolvedRules } from "./model";

/** Whether what is declared of an entity the home does not have can be declared of this row instead. */
function reassignable(rules: EntityRules, name: string, row: EntityRow) {
  if (Object.hasOwn(rules, row.key)) return false;
  if (!settingsOf(rules[name])) return true;
  return row.settable && (!rules[name].new_entity_id || domainOf(row.key) === domainOf(name));
}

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
        {unresolved.map((name) => (
          <div key={name} className="flex flex-wrap gap-2 items-center">
            <span>{name}</span>
            <button
              type="button"
              className="panel-control"
              onClick={() => editor.change([name], () => ({}))}
            >
              {text.remove}
            </button>
            <button
              type="button"
              className="panel-control"
              disabled={selection.length !== 1 || !reassignable(editor.rules, name, selection[0])}
              onClick={() =>
                editor.change([name, selection[0].key], (_, current) =>
                  current === name ? {} : editor.rules[name],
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
