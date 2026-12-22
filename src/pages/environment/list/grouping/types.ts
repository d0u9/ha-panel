import type { NamedReference } from "../../../../core/reference";
import type { RegistryKind } from "../../../../core/registry";
import type { RegistryModel } from "../../../../data/registry-model";
import type { Layout } from "../../layout/model";
import type { EntityReading } from "../../usePlacedEntities";

export interface GroupContext {
  layout: Layout;
  registries: RegistryModel;
  entityName(id: string): string;
}

export interface Grouping {
  label: string;
  registries: readonly RegistryKind[];
  keys(entity: EntityReading, context: GroupContext): readonly NamedReference[];
  unassigned: string;
}
