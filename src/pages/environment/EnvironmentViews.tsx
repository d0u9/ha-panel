import { Eye } from "lucide-react";
import { isFlag } from "../../core/record";
import { useViewState } from "../../core/view-state";
import { referenceFor } from "../../data/entity-policy";
import type { EntityPolicyEditor } from "../../data/use-entity-policy";
import { useAllEntities } from "../../ha/home";
import type { Layout } from "./layout/model";
import labels from "./list/en.json";
import { defaultGrouping, type GroupingId, isGrouping } from "./list/grouping/registry";
import { NoRooms } from "./list/NoRooms";
import { isReadingLayout, type ReadingLayout, ReadingList } from "./list/ReadingList";
import type { EntityVisibility } from "./list/Readings";
import { useHasRoom } from "./rooms";
import { usePlacedEntities, useRoomEntities } from "./usePlacedEntities";

export function EnvironmentList({ layout, admin }: { layout: Layout; admin: boolean }) {
  const [grouping, setGrouping] = useViewState<GroupingId>(
    "environment/list/grouping",
    defaultGrouping,
    isGrouping,
  );
  const hasRoom = useHasRoom();
  const placed = usePlacedEntities(layout);
  return (
    <ReadingList
      readings={placed.filter(({ id }) => hasRoom(id))}
      layout={layout}
      admin={admin}
      name="environment/list"
      grouping={grouping}
      onGroupingChange={setGrouping}
      empty={placed.length ? <NoRooms /> : <p className="reading-list__empty">{labels.empty}</p>}
    />
  );
}

export function EnvironmentRoom({
  layout,
  admin,
  policy,
}: {
  layout: Layout;
  admin: boolean;
  policy: EntityPolicyEditor;
}) {
  const [presentation, setPresentation] = useViewState<ReadingLayout>(
    "environment/room/layout",
    "cards",
    isReadingLayout,
  );
  const [showHidden, setShowHidden] = useViewState("environment/room/show-hidden", false, isFlag);
  const entities = useAllEntities();
  const hasRoom = useHasRoom();
  const hiddenCount = policy.source.ready
    ? Object.keys(entities).filter((id) => hasRoom(id) && !policy.visible(id)).length
    : 0;
  return (
    <ReadingList
      visibility={admin && policy.editable ? entityVisibility(policy) : undefined}
      hidden={
        admin && (hiddenCount > 0 || showHidden) ? (
          <button
            type="button"
            className="panel-control"
            aria-pressed={showHidden}
            onClick={() => setShowHidden(!showHidden)}
          >
            <Eye size={15} aria-hidden="true" /> {labels.showHidden} ({hiddenCount})
          </button>
        ) : null
      }
      onPresentationChange={setPresentation}
      readings={useRoomEntities(admin && showHidden ? showAll : policy.visible)}
      layout={layout}
      admin={admin}
      name="environment/room"
      grouping="room"
      presentation={presentation}
      empty={<NoRooms />}
    />
  );
}

const showAll = () => true;

/** Hiding writes the entity policy draft, the same rule Entity Manager edits. */
function entityVisibility(policy: EntityPolicyEditor): EntityVisibility {
  return {
    hidden: (id) => !policy.visible(id),
    toggle: (id) =>
      policy.change([referenceFor(id, policy.source.registry)], ({ hidden, ...rule }) =>
        hidden ? rule : { ...rule, hidden: true },
      ),
  };
}
