import { markerDisplayName, markerForMember } from "../../layout/model";
import labels from "../en.json";
import type { Grouping } from "./types";

export const marker = {
  label: labels.marker,
  registries: [],
  unassigned: labels.noMarker,
  keys(entity, context) {
    const marker = markerForMember(context.layout, entity.id);
    return marker
      ? [
          {
            id: marker.id,
            name: markerDisplayName(marker.name, context.entityName(marker.members[0])),
          },
        ]
      : [];
  },
} satisfies Grouping;
