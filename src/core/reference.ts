/** A stable ID and its current display name. */
export interface NamedReference {
  id: string;
  name: string;
}

/** The order of a list by name; equal names stay in a fixed order by ID. */
export function compareNamed(a: NamedReference, b: NamedReference) {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
