# Configuration model: one shape, one merge

**Status: implemented in both repositories and in use; a running home was [cut over](#cut-over).** This file says why
it is so and what was rejected. How it behaves is described by [Startup and deployment](project.md#startup-and-deployment)
and [contract.md](contract.md), which win where they differ from it.

Written for an agent that continues without the conversation that led here. Read it whole before the
first change. The user allows a large refactoring and wants no compatibility with the present formats.

## Problem

This is what the model replaced. Configuration goes round: configuration repository, contract, home, export, import, repository.

- **An export is a state, not a change.** The importer compares it with the repository and cannot tell
  which side is newer. An old export undoes later work in the repository, such as a renamed label. It
  cannot tell "deleted in the home" from "not deployed yet" either, so a person decides each time.
- **Each fact has several shapes.** The repository's values and the contract differ, so both repositories hold rules
  about what an item is, how it is named and how it compares.
- **The importer lists what it knows.** One non-empty section it does not know, such as `scripts`, makes it
  refuse the whole export.

The panel already merges the right way in one direction: at startup it brings the changes between the last
contract and the new one onto the stored items. `.applied.json` holds that base, per item.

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

Rules 1 to 3 are `merge` in `integration/ha_panel/merge.py`; `new_wins` is true for a deployment. One difference at
deployment: when an item goes that HA itself keeps, such as a device's placement, the labels added in HA stay with it.

## Decisions

- **The merge lives in the panel only**, as one pure module that needs neither HA nor a package outside the
  standard library. Startup uses it to deploy, and the command [import_export](contract.md#import_export) to import. The configuration
  repository holds no rule about HA: no section list, no key names, no comparison.
- **The repository gets the command from the release package it deploys**, unpacked without `__init__.py`. It must be the
  version that made the export.
- **The time of the last import stands beside the written values.** The importer sets it, also when an export changes
  nothing else, and gives it to the command as `--after`.
- **The repository's importer is thin.** Render the contract, run the command, write the changed values in
  place so that comments stay, render again and run the command once more: it must find nothing left to write.
- **A value in the repository is either written or computed.** Written ones have the contract's own shape, word for
  word, in one subtree; the import may change these. Computed ones (addresses, accounts, connections) come from
  templates. No list says which is which: what the second run still finds is computed elsewhere, and is reported.
- **Nothing is dropped silently.** Each change ends as written, as a clash or as reported. One that cannot be
  written stops no other, and returns in every export until it is dealt with. Only when the repository does not render with the
  changes at all is nothing written, and its reason is shown.
- **There is no `--remove`.** In the base but not in the home means deleted. In the contract but not in the base
  means not deployed.
- **The shape of each section** is in [contract.md](contract.md). The section decodes its document into items that are
  applied apart: a setting of an entity, a part of a device.
- **Every label is exported, and each device and entity that has one**, as now (`Items.whole`, `belonging`).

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
and 200,000 single rounds. `tests/backend/test_merge.py` holds the same on fewer:

- An import changes no item the home did not change since its base.
- The same import twice changes nothing the second time.
- After export, import and deployment, contract and home are equal.
- Whatever a deployment displaces was reported as a clash by the import before it.

It found two defects of the first draft, now rules 1 and 4. It used a toy with three items and three fields. It
covers neither the real sections nor YAML, secrets, pending items or a rebuilt home.

Limit that stays: importing an export that is not the newest can bring back an edit the home has since undone.
Rule 4 sees only exports older than one already imported. The importer shows the time of the export.

## Cut-over

The record of a home that ran before this model is in the old format and is refused, so it has no base: bring every edit made in that home into the
repository, in the new shape, before the new panel starts. Never put an entry with ordered variables through
the old contract. Back up first. The old
`ha_panel/data/` has to make way for a new record, which is a destructive action of its own: list what it holds, its
`.conflicts/` too, and what the first start will replace, and wait for approval.

Labels that the repository renamed stay in the home under their old names, as without a base nothing says that they
were declared. Every export has them until somebody deletes them there: do that before the first import.
