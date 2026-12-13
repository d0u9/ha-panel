import { useMemo } from "react";
import { bindState } from "../../binding/state";
import { useEntities } from "../../data/hass-hooks";
import { entityName } from "./entities";
import type { Layout } from "./layout";

export function usePlacedEntities(markers: Layout["markers"], admin: boolean) {
  const ids = useMemo(() => Object.keys(markers), [markers]);
  const states = useEntities(ids);

  return ids.flatMap((id, index) => {
    const state = states[index];
    const binding = bindState(state);
    if (!binding.ok && binding.issue === "missing" && !admin) return [];

    return [
      {
        id,
        point: markers[id],
        name: entityName(id, state),
        stateText: state?.state ?? "Missing",
        binding,
      },
    ];
  });
}
