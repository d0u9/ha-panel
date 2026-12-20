"""Resolve administrator references with the current HA registry."""


def resolve_reference(registry, ref):
    if "entityId" in ref:
        entity_id = ref["entityId"]
        return entity_id if registry.async_get(entity_id) is None else None
    return registry.async_get_entity_id(ref["domain"], ref["platform"], ref["uniqueId"])
