import { ChevronRight, Diff } from "lucide-react";
import type { ReactNode } from "react";
import { fill } from "../../core/text";
import type { EntityRule } from "../../data/entity-policy";
import type { Column } from "./columns";
import { deviceValue, pendingDevice } from "./devices";
import text from "./en.json";
import { ItemLabels, LabelChips } from "./ItemLabels";
import type { DeviceLine, EntityLine, GroupLine, TableLine } from "./lines";
import { type EntityRow, pendingSettings } from "./model";
import { settingNames } from "./settings";
import type { Manager } from "./use-manager";
import type { TableView } from "./use-table-view";

export interface RowProps {
  manager: Manager;
  view: TableView;
  columns: readonly Column[];
  open: (key: string) => void;
}

/** Reserves its space, so that a change moves nothing in the table. */
function DifferenceMark({ settings }: { settings: readonly (keyof typeof settingNames)[] }) {
  const label = `${text.pending}: ${settings.map((name) => settingNames[name]).join(", ")}`;
  return (
    <span className="size-4 shrink-0" title={settings.length ? label : undefined}>
      {settings.length > 0 && (
        <span className="alert-chip size-4 p-0">
          <Diff className="size-3" role="img" aria-label={label} />
        </span>
      )}
    </span>
  );
}

function Fold({
  line,
  view,
  name,
}: {
  line: DeviceLine | GroupLine;
  view: TableView;
  name: string;
}) {
  const folded = view.folded(line.key);
  return (
    <button
      type="button"
      className="entity-table__fold"
      aria-label={fill(text.toggle, { name })}
      aria-expanded={!folded}
      onClick={() => view.fold(line.key, !folded)}
    >
      <ChevronRight size={15} aria-hidden="true" />
    </button>
  );
}

/** The first cell: how deep the row stands, whether it is selected, and what it is. */
function NameCell({
  line,
  title,
  detail,
  view,
  open,
  fold,
  children,
}: {
  line: DeviceLine | EntityLine;
  title: string;
  detail: ReactNode;
  fold?: ReactNode;
  children: ReactNode;
} & Pick<RowProps, "view" | "open">) {
  const { key } = line.row;
  return (
    <th scope="row" className="entity-table__name">
      <div className="flex items-center gap-2" data-depth={line.within.length}>
        {fold ?? <span className="entity-table__fold" />}
        <input
          type="checkbox"
          aria-label={fill(text.select, { name: line.row.name })}
          checked={view.selected(key)}
          onChange={(event) => view.select([key], event.target.checked)}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="entity-table__open"
              title={fill(text.open, { name: line.row.name })}
              onClick={() => open(key)}
            >
              {title}
            </button>
            {children}
          </div>
          {detail}
        </div>
      </div>
    </th>
  );
}

function Cells({
  columns,
  value,
  labels,
}: {
  columns: readonly Column[];
  value: (column: Column) => string;
  labels: ReactNode;
}) {
  return columns.map((column) => (
    <td key={column} className={column === "state" ? "tabular-nums" : undefined}>
      {column === "labels" ? labels : value(column) === text.none ? "–" : value(column)}
    </td>
  ));
}

function LabelCell({ line, manager }: { line: DeviceLine | EntityLine; manager: Manager }) {
  const { row } = line;
  const targets =
    line.kind === "device"
      ? { devices: [line.row], entities: [] }
      : { devices: [], entities: [line.row] };
  return (
    <ItemLabels
      {...{ targets, manager }}
      className="entity-table__labels"
      title={row.tags.join(", ")}
    >
      {row.tags.length ? (
        <LabelChips labels={row.ownLabels} />
      ) : (
        <span className="text-xs text-muted">
          {row.settable ? text.addLabels : text.notPossible}
        </span>
      )}
    </ItemLabels>
  );
}

function GroupTableRow({ line, view, columns }: { line: GroupLine } & RowProps) {
  return (
    <tr className="entity-table__group">
      <th scope="rowgroup" className="entity-table__name">
        <div className="flex items-center gap-2">
          <Fold {...{ line, view }} name={line.name} />
          <span className="wrap-anywhere">{line.name}</span>
          <span className="text-xs font-normal text-muted tabular-nums">{line.count}</span>
        </div>
      </th>
      <td colSpan={columns.length + 3} />
    </tr>
  );
}

function DeviceTableRow({ line, manager, view, columns, open }: { line: DeviceLine } & RowProps) {
  const { row, entities, total } = line;
  const count = fill(entities.length < total ? text.entityCountOf : text.entityCount, {
    count: entities.length,
    total,
  });
  return (
    <tr className="entity-table__device" data-selected={view.selected(row.key) || undefined}>
      <NameCell
        {...{ line, view, open }}
        title={row.name}
        fold={line.folds ? <Fold {...{ line, view }} name={row.name} /> : undefined}
        detail={
          <p className="truncate text-caption font-normal text-muted">
            {[row.description, count].filter(Boolean).join(" · ")}
          </p>
        }
      >
        <DifferenceMark settings={pendingDevice(row.device, row.rule)} />
      </NameCell>
      <Cells
        columns={columns}
        value={(column) => deviceValue(row, column)}
        labels={<LabelCell {...{ line, manager }} />}
      />
      <td colSpan={3} className="entity-table__switches text-center">
        {entities.length > 0 && (
          <button
            type="button"
            className="cursor-pointer text-xs text-accent hover:underline"
            onClick={() =>
              view.select(
                entities.map(({ key }) => key),
                true,
              )
            }
          >
            {fill(text.selectEntities, { count: entities.length })}
          </button>
        )}
      </td>
    </tr>
  );
}

function EntityTableRow({
  line,
  manager,
  view,
  columns,
  open,
  errors,
}: { line: EntityLine; errors?: readonly string[] } & RowProps) {
  const { row } = line;
  const rule = manager.policy.rule(row.id);
  return (
    <tr data-selected={view.selected(row.key) || undefined}>
      <NameCell
        {...{ line, view, open }}
        title={line.title}
        detail={
          <>
            <p className="truncate font-mono text-caption font-normal text-muted">{row.id}</p>
            {errors?.map((message) => (
              <p key={message} role="alert" className="text-xs font-normal whitespace-normal">
                {message}
              </p>
            ))}
          </>
        }
      >
        {row.entry?.disabledBy && <span className="label-chip">{text.disabled}</span>}
        {row.availability === text.unavailable && (
          <span className="label-chip border-dashed text-muted">{text.unavailable}</span>
        )}
        <DifferenceMark settings={pendingSettings(row, rule?.settings)} />
      </NameCell>
      <Cells
        columns={columns}
        value={(column) => (column === "state" ? row.display : row[column])}
        labels={<LabelCell {...{ line, manager }} />}
      />
      <EntitySwitches {...{ row, rule, manager }} />
    </tr>
  );
}

function EntitySwitches({
  row,
  rule,
  manager,
}: {
  row: EntityRow;
  rule?: EntityRule;
  manager: Manager;
}) {
  const { hidden_by, disabled_by } = rule?.settings ?? {};
  const enabled = (disabled_by === undefined ? row.entry?.disabledBy : disabled_by) == null;
  const visible = (hidden_by === undefined ? row.entry?.hiddenBy : hidden_by) == null;
  const switches = [
    {
      name: text.enabled,
      on: enabled,
      possible: row.settable,
      set: (on: boolean) => manager.setEntities([row], () => ({ disabled_by: on ? null : "user" })),
    },
    {
      name: text.ha,
      on: visible,
      possible: row.settable,
      set: (on: boolean) => manager.setEntities([row], () => ({ hidden_by: on ? null : "user" })),
    },
    {
      name: text.panel,
      on: !rule?.hidden,
      possible: true,
      set: (on: boolean) =>
        manager.changeRules([row], (current) => ({ ...current, hidden: on ? undefined : true })),
    },
  ];
  return switches.map(({ name, on, possible, set }, index) => (
    // Nothing shows an entity that is switched off, whatever the other two say; they keep their value.
    <td
      key={name}
      className="entity-table__switches"
      data-idle={(index > 0 && !enabled) || undefined}
    >
      <label title={name}>
        <input
          type="checkbox"
          aria-label={`${row.id} ${name}`}
          disabled={!possible}
          checked={on}
          onChange={(event) => set(event.target.checked)}
        />
      </label>
    </td>
  ));
}

export function TableLineRow({
  line,
  errors,
  ...props
}: { line: TableLine; errors?: readonly string[] } & RowProps) {
  if (line.kind === "group") return <GroupTableRow line={line} {...props} />;
  if (line.kind === "device") return <DeviceTableRow line={line} {...props} />;
  return <EntityTableRow line={line} errors={errors} {...props} />;
}
