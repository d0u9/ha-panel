import labels from "./en.json";

/** Says why a view by room is empty: no visible entity has one. */
export function NoRooms() {
  return <p className="reading-list__empty">{labels.noRooms}</p>;
}
