import { isText } from "../../core/record";
import type { Subpage } from "../../core/subpage";
import { useViewState } from "../../core/view-state";
import { useColumns } from "../../data/use-columns";
import { PageScroll } from "../../theme/PageScroll";
import { BulkEdit } from "./BulkEdit";
import { defaultColumns, shownColumns } from "./columns";
import { Detail } from "./Detail";
import { EntityTable } from "./EntityTable";
import text from "./en.json";
import { Toolbar } from "./Toolbar";
import { Unresolved } from "./Unresolved";
import { type Manager, useManager } from "./use-manager";
import { useTableView } from "./use-table-view";

const table = "entity-manager";

function Notices({ manager, columnsError }: { manager: Manager; columnsError: string }) {
  const errors = [...(manager.failed ? [text.error] : []), ...manager.errors, columnsError];
  return (
    <>
      {manager.loading && <p role="status">{text.loading}</p>}
      {errors.filter(Boolean).map((error) => (
        <p key={error} role="alert">
          {error}
        </p>
      ))}
      {!manager.canSave && !manager.loading && <p>{text.readOnly}</p>}
    </>
  );
}

function EntityManager() {
  const manager = useManager();
  const view = useTableView(manager);
  const saved = useColumns(table, defaultColumns, text.columnsFailed);
  const [opened, setOpened] = useViewState("entity-manager/opened", "", isText);
  const columns = shownColumns(saved.columns, view.tree);
  const { selection } = view;
  const selecting = selection.devices.length + selection.entities.length > 0;
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <h1 className="text-2xl font-semibold">{text.title}</h1>
      <Toolbar
        {...{ manager, view }}
        columns={shownColumns(saved.columns, false)}
        chooseColumns={saved.choose}
      />
      <Notices manager={manager} columnsError={saved.error} />
      <fieldset
        disabled={manager.saving || manager.loading || manager.failed}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-3"
      >
        {selecting && <BulkEdit {...{ manager, view }} />}
        <div className="relative flex min-h-0 flex-1 gap-3">
          <div className="entity-table__frame">
            <PageScroll page={table}>
              <EntityTable {...{ manager, view, columns }} open={setOpened} />
              <Unresolved
                rows={manager.rows}
                editor={manager.editor}
                selection={selection.entities}
              />
            </PageScroll>
          </div>
          {opened && <Detail {...{ opened, manager }} close={() => setOpened("")} />}
        </div>
      </fieldset>
    </section>
  );
}

export const entityManager: Subpage<never> = {
  id: "entity-manager",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: EntityManager,
};
