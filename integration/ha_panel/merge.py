"""The one rule for bringing what changed between two versions onto a third: {name: {field: value}} documents.

It knows no section, file or home. docs/configuration-model.md says why it is so.
"""

MISSING = object()


def merge(base, new, onto, new_wins, sets=lambda _name: ()):
    """Return onto with what differs between base and new, and the clashes as (name, field or None, new, onto).

    A clash is what both sides changed differently: new_wins says whether new replaces it or onto stays.
    sets(name) returns the fields of an item whose value is a set. No argument is changed.
    """
    result, clashes = dict(onto), []
    for name in dict.fromkeys((*base, *new)):
        before, after, there = base.get(name), new.get(name), onto.get(name)
        if after in (before, there):
            continue
        if before is not None and (after is None or there is None):
            # One side deleted it: against a change of the other that is a clash, whatever field changed.
            if there is None or told(there) != told(before):
                clashes.append((name, None, after, there))
                if not new_wins:
                    continue
            result.pop(name, None)
            if after is not None:
                result[name] = after
            continue
        result[name], fields = merge_fields(before or {}, after, there or {}, new_wins, sets(name))
        clashes += [(name, field, after.get(field), (there or {}).get(field)) for field in fields]
    return result, clashes


def merge_fields(before, after, there, new_wins, sets=()):
    """Do the same for the fields of one item; return them and the names of those that clash.

    A field without a value and one that is missing are no clash, but only the first is written.
    """
    result, clashes = dict(there), []
    for field in dict.fromkeys((*before, *after)):
        old, value, current = (item.get(field, MISSING) for item in (before, after, there))
        if value in (old, current):
            continue
        if field in sets:
            # Element by element, so what the other side added stays.
            old, wanted, current = (set() if one in (MISSING, None) else set(one) for one in (old, value, current))
            merged = sorted((current | (wanted - old)) - (old - wanted))
            value = merged or (value if value in (MISSING, None) else [])
        elif there.get(field) not in (before.get(field), after.get(field)):
            clashes.append(field)
            if not new_wins:
                continue
        if value is MISSING:
            result.pop(field, None)
        else:
            result[field] = value
    return result, clashes


def told(item):
    return {field: value for field, value in item.items() if value is not None}
