import { Eye } from "lucide-react";
import { useState } from "react";
import { referenceFor } from "../../data/entity-policy";
import type { EntityPolicyEditor } from "../../data/use-entity-policy";
import { useAllEntities } from "../../ha/home";
import type { Layout } from "./layout/model";
import labels from "./list/en.json";
import { defaultGrouping, type GroupingId } from "./list/grouping/registry";
import { type ReadingLayout, ReadingList } from "./list/ReadingList";
import type { EntityVisibility } from "./list/Readings";
import { usePlacedEntities, useRoomEntities } from "./usePlacedEntities";

export function EnvironmentList({ layout, admin }: { layout: Layout; admin: boolean }) {
  const [grouping, setGrouping] = useState<GroupingId>(defaultGrouping);
  return (
    <ReadingList
      readings={usePlacedEntities(layout)}
      layout={layout}
      admin={admin}
      grouping={grouping}
      onGroupingChange={setGrouping}
      emptyMessage={labels.empty}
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
  const [presentation, setPresentation] = useState<ReadingLayout>("cards");
  const [showHidden, setShowHidden] = useState(false);
  const entities = useAllEntities();
  const hiddenCount = policy.source.ready
    ? Object.keys(entities).filter((id) => !policy.visible(id)).length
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
      grouping="room"
      presentation={presentation}
      emptyMessage={labels.noEntities}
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
