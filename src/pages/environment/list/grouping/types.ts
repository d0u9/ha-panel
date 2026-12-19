import type { NamedReference } from "../../../../core/reference";
import type { RegistryKind, RegistryModel } from "../../../../data/registry-model";
import type { Layout } from "../../layout/model";
import type { PlacedEntity } from "../../usePlacedEntities";

export interface GroupContext {
  layout: Layout;
  registries: RegistryModel;
  entityName(id: string): string;
}

export interface Grouping {
  label: string;
  registries: readonly RegistryKind[];
  keys(entity: PlacedEntity, context: GroupContext): readonly NamedReference[];
  unassigned: string;
}
