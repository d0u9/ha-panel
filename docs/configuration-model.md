# Configuration model: one shape, one merge

**Status: design of 2026-12-30, nothing of it is implemented.** The running code is described by
[Startup and deployment](project.md#startup-and-deployment) and [contract.md](contract.md). A step that
lands moves its part there and deletes it here; when all have, this file goes.

Written for an agent that continues without the conversation that led here. Read it whole before the
first change. The user allows a large refactoring and wants no compatibility with the present formats.

## Problem

Configuration goes round: configuration repository, contract, home, export, import, repository.

- **An export is a state, not a change.** The importer compares it with the repository and cannot tell
  which side is newer. An old export undoes later work in the repository, such as a renamed label. It
  cannot tell "deleted in the home" from "not deployed yet" either, so a person decides each time.
- **Each fact has several shapes.** The repository's values, the contract, the export and the panel's items
  differ, so both repositories hold rules about what an item is, how it is named and how it compares.
- **The importer lists what it knows.** One non-empty section it does not know, such as `scripts`, makes it
  refuse the whole export.

The panel already merges the right way in one direction: `merge` in `reconcile.py` brings the changes
between the last contract and the new one onto the stored items. `.applied.json` holds that base, per item.

## Model

Everything is a **named item**: `{kind: {name: {field: value}}}`. Contract, base, export and the part of the
repository that people write all have this shape.

| Document | Is                                               | Held by                             |
| -------- | ------------------------------------------------ | ----------------------------------- |
| contract | what the repository wants now                    | configuration repository, rendered  |
| base     | the contract this home merged last               | the panel's record, `.applied.json` |
| home     | what the home has now, pending items as wanted   | read from HA when asked             |
| export   | base, home, time of the export, what is left out | made on request, never stored       |

One operation, `merge(base, new, onto)`: bring what differs between `base` and `new` onto a third document.

| Direction | base          | new      | onto     | A clash                                                        |
| --------- | ------------- | -------- | -------- | -------------------------------------------------------------- |
| deploy    | record's base | contract | home     | the contract wins, the home's version is kept in `.conflicts/` |
| import    | export's base | home     | contract | nothing is written for that field; the user is asked           |

After a deployment the contract becomes the base. An import changes neither home nor base.

### Merge rules

1. **The item first.** One side deleted it and the other changed it: always a clash, whatever field changed.
2. **Then each field.** Only one side changed it: that side counts. Both made the same change: nothing to do. Both
   changed it differently: a clash.
3. **Sets merge by element.** `labels` is a set: what was added is added, what was removed is removed, so it
   never clashes. The kind declares which of its fields are sets.
4. **An export older than the last imported one is refused.** Its changes were taken already; taking them again
   undoes what was changed since.

Reference implementation, as simulated. `new_wins` is true for a deployment.

```python
def merge(base, new, onto, new_wins, sets=("labels",)):
    """Return onto with the changes between base and new, and the clashes as (name, field or None, new, onto)."""
    result, clashes = dict(onto), []
    for name in sorted(base.keys() | new.keys()):
        before, after, there = base.get(name), new.get(name), onto.get(name)
        if after in (before, there):
            continue
        if before is not None and (after is None or there is None):
            if there != before:
                clashes.append((name, None, after, there))
                if not new_wins:
                    continue
            result.pop(name, None)
            if after is not None:
                result[name] = after
            continue
        before, item = before or {}, dict(there or {})
        for field in sorted(before.keys() | after.keys()):
            old, value, current = before.get(field), after.get(field), item.get(field)
            if value in (old, current):
                continue
            if field in sets:
                old, value, current = (set(one or ()) for one in (old, value, current))
                value = sorted((current | (value - old)) - (old - value)) or None
            elif current != old:
                clashes.append((name, field, value, current))
                if not new_wins:
                    continue
            item.pop(field, None)
            if value is not None:
                item[field] = value
        result[name] = item
    return result, clashes
```

## Decisions

- **The merge lives in the panel only**, as one pure module that needs neither HA nor a package outside the
  standard library. Startup uses it to deploy. A command beside `check` uses it to import. The configuration
  repository holds no rule about HA: no section list, no key names, no comparison.
- **The repository's importer is thin.** Render the contract, run the command, write the changed values in
  place so that comments stay, render again. The second render must equal the merged contract.
- **A value in the repository is either written or computed.** Written ones have the contract's own shape, word for
  word, in one subtree; the import may change these. Computed ones (addresses, accounts, connections) come from
  templates. No list says which is which: what the second render still lacks is computed elsewhere, and is
  reported with its value.
- **Nothing is dropped silently.** Each change ends as written, as a clash or as reported. One that cannot be
  written stops no other, and returns in every export until it is dealt with.
- **There is no `--remove`.** In the base but not in the home means deleted. In the contract but not in the base
  means not deployed.
- **An automation, script or scene is one field, `entry`, of YAML text.** Its body is HA's format, not ours, and
  the order of a mapping has a meaning: HA renders `variables` one after another. A renderer that sorts
  mapping keys, as the repository's does, silently breaks an entry passed as a mapping. Verified on
  2026-12-30. Text also keeps comments and values that only YAML has.
- **The export repeats the base's text for an entry that means the same.** The panel can parse YAML; the
  merge then compares text only.
- **A device is one item.** Its connection (integration, host, options) and its placement (name, area, labels) are
  fields of it; today they are two sections. Its address identifies it, its name in the document is the repository's
  identifier.
- **An entity's name is `<domain>/<platform>/<unique ID>`**, split at the first two slashes, as a unique ID may hold
  more. An entity without a unique ID is named by its entity ID, which has no slash. A unique ID that
  starts with a secret keeps the form [contract.md](contract.md) gives.
- **Every label is exported, and each device and entity that has one**, as now (`Items.whole`, `belonging`).

### Behaviour that changes

- Deploying no longer removes a label somebody added in HA to a declared device or entity.
- For the same reason `labels: []` no longer clears labels set in HA. Import first, then remove them.
- Exports, contracts and stored sections in the present formats are refused.

## Rejected

| Idea                                                   | Why not                                                                                  |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Add `scripts` and `scenes` to the importer's lists     | Mends one symptom; the export stays a state without a base                               |
| Put all rules of the present importer into one table   | Tidier, with the same defect; HA rules stay in two repositories                          |
| Export only a list of changes, each with its old value | The importer must still know how sets and items compare; a rebuild needs the whole state |
| Find the base in the repository's history              | Depends on knowing what was deployed; the home knows it                                  |
| Let Git merge exported files                           | Merges lines, not items; computed values and comments get in the way                     |
| Import by itself, the panel pushing to the repository  | Needs credentials in the home; only a person knows whether a change was a trial          |

## What was checked

A simulation ran 20,000 random histories of 25 steps (edit either side, deploy, export, import any earlier export)
and 200,000 single rounds. It held these, which the tests of the merge must hold again:

- An import changes no item the home did not change since its base.
- The same import twice changes nothing the second time.
- After export, import and deployment, contract and home are equal.
- Whatever a deployment displaces was reported as a clash by the import before it.

It found two defects of the first draft, now rules 1 and 4. It used a toy with three items and three fields. It
covers neither the real sections nor YAML, secrets, pending items or a rebuilt home.

Limit that stays: importing an export that is not the newest can bring back an edit the home has since undone.
Rule 4 sees only exports older than one already imported. The importer shows the time of the export.

## Open, to settle before the step that needs it

1. **Renaming a device's identifier.** Taken as removal plus addition it would delete HA's config entry. Proposal:
   the merge gets devices matched by address first, so a new identifier for a known address is a rename.
2. **How the repository runs the command.** From the release package it deploys, from a checkout, or in HA's
   container, where `check` already runs. Proposal: the release package. It must be the version that made the export.
3. **Where the time of the last import is kept.** Proposal: beside the written values, set by the importer.
4. **Entity IDs.** The home makes one up for every entity, and an export has them all. Only one that something refers to
   matters to a rebuilt home. The repository decides that now by searching the texts; the panel does not see
   what only the repository has, such as helpers.
5. **Environment.** The record has only its revision, no content. It needs its items in the record like every other
   section. Proposal: layout and image are one item, compared whole.
6. **The panel's frontend** reads and saves the present documents (`src/data/entity-policy.ts`,
   `src/data/device-rules.ts`). Whether its API takes the new shape in the same step.

## Steps

Each is reviewed alone and keeps the behaviour of [What is reconciled](project.md#what-is-reconciled) except as
listed above. Ask the user before each run environment, and before anything touches a real home.

1. The merge module with the simulation as its test; `reconcile.py` uses it. Formats stay.
2. The new shape in contract, record and sections: `contract.md`, `contracts/example`, `check`, frontend.
3. The export with its base; the command that merges it.
4. In the configuration repository: written values in the contract's shape, the thin importer; the old importer,
   its rules and their tests are deleted.
5. Cut-over of a home. Its record is in the old format, so it has no base: bring every edit made in it into the
   repository, in the new shape, before the new panel starts. Never put an entry with ordered variables through
   the old contract. Back up first; list what the first start will replace and wait for approval.
