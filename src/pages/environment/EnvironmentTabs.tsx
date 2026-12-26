import { ChartNoAxesCombined, DoorOpen, List, Map as MapIcon } from "lucide-react";
import type { KeyboardEvent } from "react";
import { oneOf } from "../../core/record";
import pageLabels from "./en.json";
import historyLabels from "./history/en.json";
import labels from "./list/en.json";

const views = [
  { id: "floor", title: pageLabels.floorPlan, Icon: MapIcon },
  { id: "room", title: labels.room, Icon: DoorOpen },
  { id: "room-history", title: historyLabels.roomHistory, Icon: ChartNoAxesCombined },
  { id: "list", title: pageLabels.list, Icon: List },
] as const;

export type EnvironmentView = (typeof views)[number]["id"];
export const isEnvironmentView = oneOf(views.map(({ id }) => id));

export function EnvironmentTabs({
  prefix,
  view,
  onSelect,
}: {
  prefix: string;
  view: EnvironmentView;
  onSelect: (view: EnvironmentView) => void;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = views.findIndex(({ id }) => id === view);
    const last = views.length - 1;
    const next = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;

    event.preventDefault();
    event.currentTarget.querySelectorAll("button")[next]?.focus();
    onSelect(views[next].id);
  }

  return (
    <div
      className="environment-tabs max-w-full flex-wrap"
      role="tablist"
      aria-label={pageLabels.views}
      onKeyDown={onKeyDown}
    >
      {views.map(({ id, title, Icon }) => (
        <button
          type="button"
          className="panel-control"
          role="tab"
          key={id}
          id={`${prefix}-${id}-tab`}
          aria-selected={id === view}
          aria-controls={`${prefix}-${id}-view`}
          tabIndex={id === view ? 0 : -1}
          onClick={() => onSelect(id)}
        >
          <Icon aria-hidden="true" size={15} />
          {title}
        </button>
      ))}
    </div>
  );
}
