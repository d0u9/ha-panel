# Project requirements

This document records decided requirements. It describes the target design,
not finished functionality.

## Purpose

A redesigned Home Assistant dashboard, built as a custom sidebar panel
registered by the `ha_panel` integration instead of generated Lovelace YAML.
Pages are fully custom. HA owns entity data; n8n supplies its
declared schemas and publication status, and the configuration repository supplies authored
distribution configuration.

## Requirements

- **Inside Home Assistant in deployed environments.** The panel is served
  and loaded by the HA frontend. A standalone production web application is
  out of scope. A local development host may mount the same element with
  invented data.
- **HA login.** Only logged-in HA users see the panel. The frontend holds no
  separate token; it uses the session HA gives it. The panel code itself is served
  from `/ha_panel/` without login, so it carries no deployment data.
- **Live HA data.** States come from `hass.states` and update on push. History,
  statistics and the area, device and entity registries come from
  `hass.connection` websocket commands. Only the
  backend calls services. Nothing is copied into a static snapshot.
- **One stream per data source.** However many elements show the same data,
  the panel holds one HA subscription for it, shared through a
  reference-counted collection (`getCollection` from
  `home-assistant-js-websocket`). The stream closes 5 seconds after its last
  viewer leaves, so switching subpages does not resubscribe.
- **Fully custom pages.** Layout and styling are written in code, not
  limited to the Lovelace card grid.
- **Per-user subpages.** The panel shows only the subpages the
  user-to-subpage table allows for the current user (`hass.user.id`).
  - A user missing from the table sees an empty page asking them to contact
    an administrator for access.
  - This only shapes the interface. HA users can still read entities through
    the API, and every user who sees the panel receives the whole table in
    `panel.config`. Real isolation needs HA's own admin boundary
    (`require_admin`).

## User-to-subpage table

- The maintainer writes the table in the configuration repository, keyed by
  that repository's account names, for example
  `alice: [overview, temperature]`.
- The configuration repository renders that table, keyed by account name,
  into `ha_panel.users` in the integration's YAML configuration. At startup
  the integration resolves each account name to its HA user ID through the
  login credentials and supplies the table keyed by ID in the main panel's
  `panel.config`. An account name with no HA user is logged as a warning and
  never stops startup. For example:

  ```yaml
  ha_panel:
    title: Example home
    users:
      alice: [environment, app-devices, entity-manager, settings]
      bob: [environment]
  ```
- The panel matches only `hass.user.id`. Display names can change and are
  never keys.
- A new or renamed account takes an HA restart; HA fires no event when it
  links login credentials to a user.
- A role layer (user to role, role to subpages) is added only when several
  users share the same subpages.

## Structure

- One sidebar entry with its own navigation between subpages, such as an
  overview and a temperature page.
- Each subpage has its own URL under the panel path, taken from the `route`
  property HA passes, so it can be bookmarked and the back button works.
- Going back shows what the user left: the open view, its sorting, search and scroll position, and the
  open dialog. Home Assistant removes the panel when another page opens, so the panel keeps these in the
  browser's own entry for that visit (`history.state`). It holds view choices, search text and the entity IDs of the open dialog; a browser that
  restores its tabs may keep it with them. It is no panel data: a new
  visit from the sidebar starts afresh. Unsaved drafts are not kept.
- The integration registers the standalone settings page at `/ha-panel-settings`. It identifies entries with `config.ha_panel` and sets `config.ha_panel.entry` to the standalone page ID. The shell reads destinations from `hass.panels`.
- Settings has a standalone entry with `require_admin: true`. It is linked
  from the main panel for administrators assigned the settings subpage. Settings shows the version embedded by
  the build. Releases use the Git tag and development builds use the
  package version.
- Devices & Entities, called Entity Manager in this document, is registered at `/ha-panel-entity-manager` with
  `require_admin: true` and is linked for administrators assigned `entity-manager`.
- `panel.config` holds one section per subpage, read only by that subpage.
  It holds authored settings, never page data.

## Startup and deployment

The configuration repository places files; `ha_panel` does the rest inside Home Assistant. Nothing
outside HA calls HA to set it up. This section is the design, and [its steps](#steps) are implemented.
What comes after it, one shape and one merge for deployment and import, is designed in
[Configuration model](configuration-model.md); of its steps only those in the configuration repository and the cut-over are left.

### Terms

Use these words, and no synonyms, in code, documentation and messages.

| Term       | Meaning                                                                                |
| ---------- | -------------------------------------------------------------------------------------- |
| contract   | The files the configuration repository supplies, in the format this repository defines |
| check      | Validates the contract; needs no running HA                                            |
| preflight  | The configuration repository's step in the container before HA starts                  |
| seed files | The empty `automations.yaml`, `scripts.yaml` and `scenes.yaml` that HA needs to start  |
| onboarding | HA's own first-run setup, which creates the owner; it happens once                     |
| owner      | HA's own term for its first administrator; there is one, and it cannot be deactivated  |
| reconcile  | Works out what changed since the contract was last applied, removals included          |
| record     | What was last applied, kept in the panel data store                                    |
| pending    | A change that is not applied to HA yet                                                 |

### Who does what

| Configuration repository                                    | This repository                                |
| ----------------------------------------------------------- | ---------------------------------------------- |
| Supplies the contract and mounts it read-only               | Defines the contract and its validation        |
| Runs `check` before installation                            | Provides the `check` command                   |
| Owns `preflight`: when it runs, and creating the seed files | Says how to recognise an existing installation |
| Sends notifications, through an automation                  | Reports problems in Repairs                    |

### Contract

[The contract page](contract.md) defines what both sides rely on: the files, the `contract` setting,
the `check` command, what `preflight` does and how it recognises a new installation.

- On a new installation an invalid contract keeps HA from starting; nothing is running yet, so
  nothing is lost. On an existing one HA always starts, whatever the contract holds.
- Whether seed files exist does not say whether an installation is new: one may have been deleted.
- `reconcile` uses the validation of `check`. On an existing installation a section that fails it is
  `refused` and stays as last applied; the other sections still apply.

### Phases

| Phase     | Work                        | Afterwards                        |
| --------- | --------------------------- | --------------------------------- |
| Before HA | `preflight`                 | The process ends                  |
| Startup   | `onboard`, then `reconcile` | Contract and secrets are released |
| Runtime   | `run`, pages, saves         | Never reads `desired/`            |

- Startup never writes the declared state to HA and never waits for a device or connection. It
  works out the pending items and hands them on.
- Most starts do nothing: onboarding is complete and the contract is unchanged.
- Runtime code never imports startup code.

### Handoff between phases

Phases exchange data, never calls into each other. The data may change; the functions that
exchange it are fixed.

| From, to           | What is handed over                                                          |
| ------------------ | ---------------------------------------------------------------------------- |
| check, its caller  | exit code                                                                    |
| onboard, reconcile | the owner: `created` at this start, `existing`, or `missing` with the reason |
| startup, runtime   | one list of `Pending` items                                                  |

A `Pending` item holds its section, its key, the wanted state or its removal, a reason and one of
three states. It never holds a secret; `run` looks it up by the item.

| State     | What `run` does                                                 |
| --------- | --------------------------------------------------------------- |
| `waiting` | Tries when HA changes accordingly, and every `retry_seconds`    |
| `failed`  | Reports it and tries every `retry_seconds`                      |
| `refused` | Reports it and does not try again until the declaration changes |

The fixed functions:

| Function                                               | Does                                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `check(contract)`                                      | Returns the problems of a contract                                                   |
| `onboard(contract, home, settings)`                    | Creates the owner, completes onboarding, returns the owner's state and why it failed |
| `reconcile(contract, store, owner)`                    | Merges the contract into the store and returns the `Pending` items                   |
| `run(pending, home, store, secrets, settings, logger)` | The one executor: applies, records, retries and reports items                        |
| `changes(before, after)`                               | One pure function per section: the items that differ, removals included              |

- `settings` is the data a phase needs: `onboarding.json` (time limit and language) for `onboard`,
  `timing.json` for `run`.
  `secrets` reads one secret by name when asked. The entry point passes both, and the logger.
- Handoff goes one way: a later phase never calls an earlier one.
- Sections only compute. No section has its own retry or HA subscription. When nothing is pending,
  `run` holds neither.
  `missing.py` keeps a subscription, since an entity can be removed at any time; it only reads and reminds.
- `run` returns its one executor. A save in the panel stores the section and hands its changes to
  it.
- A new need changes the data, not this list. Adding a function, or changing what one takes or
  returns, needs the user's approval.
- The data changes in place, without versions: both sides ship in the same release.

### Onboarding

- Everything HA-specific is in the compatibility layer, `integration/ha_panel/ha/onboarding.py`:
  the steps, their requests, the token, the session and the reason codes. `onboard` only asks the
  home for an `Owner`, declared in `wanted.py`, through `ensure`, and learns whether it was created,
  existed or is missing. When HA changes its onboarding, only that module changes.
- `onboard` runs inside HA's process during `async_setup`, with a time limit, and issues its own
  token through HA's authentication. It makes no login attempt, so HA logs no failed one.
- It uses an HTTP session of its own. HA's shared session needs zeroconf and fails without network.
- It continues from the first step that is not complete. When an interruption kept the owner's
  password but lost the user, which HA saves later, that password is removed and the owner made again.
  This is done also when every step is saved as complete. A home that has users but no owner is left
  alone: HA makes only its first user the owner.
- Accounts, areas, labels and device placement wait for onboarding: it creates the owner and default
  areas, which would clash with declared ones made before it.
- The language is `en`: HA derives the IDs of its default areas from it. Each user still chooses the
  language of the interface. The language and the time limit are in `onboarding.json`.
- A failure is logged once, as a warning with the step and a reason code, and HA starts. The log
  names no account. HA's own wizard is then the way to finish; items wait until it is, and apply
  without a restart.
- A contract that names a different owner than HA has is `refused` for that item; the other items
  still apply. Ownership is never transferred automatically.

### What is reconciled

```
contract --if changed, merge--> stored sections --minus the record--> pending --run--> HA
panel save ---------------------------^
```

- **Only a change is applied.** A section or secret that is unchanged is not compared with HA, so an
  edit made in HA survives restarts, reinstalls and HA upgrades.
- **Only the changed part is applied.** An item HA has but the contract never declared is never
  touched.
- **Every merge is the same one.** `merge.py` brings what changed between two versions onto a third, item by
  item, then field by field: startup merges the contract into the stored sections with it, and `run` what is
  pending into what HA has.
- **Labels are merged one by one.** The contract adds and removes the labels it changed. One that was added to
  the device or entity in HA stays, also when the contract no longer has that device or entity, and is no conflict. So an
  empty list in the contract takes away only what the contract had declared; the panel, which shows what HA has, can take away any.
- **Each change is applied once.** After that HA may be edited freely. A device that is not
  discovered yet stays pending until it appears, is set once and is then left alone.
- **The contract wins a conflict.** There is one when the contract changes or removes something that
  was also edited in HA or the panel. The displaced version goes to `data/.conflicts/` first; an edit
  that the contract has too displaces nothing, however the file is laid out. A home
  that had no owner at this start was not edited: its own default areas are replaced without a copy.
  After an item failed, what differs from what the failed attempt left is an edit, and is preserved.
- **A failed or interrupted item stays pending.** The record changes per item, after it succeeded
  and HA saved it: HA keeps a new area in memory for ten seconds or longer. An item is therefore
  recorded `save_seconds` after the last change, when HA stops in order, or before the next save in
  the panel. After a crash in between it is applied again, which changes nothing when HA has it, but
  replaces an edit of the same item made in those seconds; its version is preserved.
  Pending is always recomputed at startup from the stored sections and the record, never saved;
  this also keeps panel saves and removals that were not applied yet.
- **Nothing counts while HA stops.** What changes then may miss HA's last save, so it is neither
  started nor recorded, and the next start does it. An entry of HA's own files may still be written, as
  that is saved at once; it is not recorded, so the next start finds it as wanted.
- **No account before the owner.** HA makes the first user the owner, whoever that is. While HA has
  no owner, every account waits.
- **No password without a user.** At sign-in HA makes a user of its own, an administrator, for a
  password that has none. An account's user is therefore made and saved before its password, and one
  found without its user is made again in its declared group, whatever the record says. An account
  deleted in HA has no password left and stays deleted.
- **More rights than declared are shown, not changed.** An account declared below administrator
  that is one in HA is raised in Repairs, one issue per account: HA does not say
  whether an administrator or a sign-in gave the rights. Decided on 2026-12-24.
- **A panel edit starts from what HA has.** The API gives a change-driven document with HA's current
  values. A save therefore applies what the administrator changed, also when that is a value applied
  before, and leaves the rest of HA alone.
- **HA's own files.** Automations, scripts and scenes are stored only in HA's YAML files, so `run`
  writes their entries there through `store.py` and reloads them. What is pending for them is the
  merged contract minus the applied entries. The other entries keep their value and place. HA's editors
  drop comments when they save, and so does `run`; it first keeps the file in `data/.conflicts/`. A file
  that cannot be read, for a tag such as `!secret`, or that has the entry twice, is reported and left
  alone. These files outlive a reset of HA, so an edited entry is preserved then too.
- **MQTT.** The form of HA replaces the whole connection, so it also gets what stays, and stored
  certificates are kept. A setting or secret that is no longer declared is cleared; an option is not,
  because its default is not known. Which secret changed is not known either, so one changed secret
  sets them all. A broker HA has but nothing declares is neither changed nor exported. HA tests the
  connection before it takes new settings; from then on they are applied, and a broker that is
  unreachable later is HA's to report.
- **Matter.** `integrations.json` may declare the address of the Matter Server as
  `{"matter": {"url": "ws://host-a:5580/ws"}}`. `run` adds the connection, or gives the one HA has this
  address, through HA's form, which first tests it. While the server does not answer, a Repairs issue
  names the address and what to do. A declaration that is removed leaves the connection: the names and
  areas of the Matter devices would go with it. The devices themselves are paired in HA.
- **Order.** Areas and labels come before what refers to them. Removals run after every change,
  backwards through the sections, so that nothing refers to an area when it is deleted. The proxy
  settings come last, because they restart HA; items that only wait do not hold them back.
  Onboarding does, for `retry_seconds`: a restart would cut it off, but the wizard may need the proxy
  settings. They are recorded only after the restart, when they are in use; a trial HA recorded as failed is `refused`.
- **Names that change places.** HA allows an area name, label name or entity ID only once. When
  declared items hold each other's new one, `run` gives them another for the moment and tries again.
  One that an undeclared object holds is reported, and nothing moves. What counts is the
  name an item has in HA, so this also holds for the default areas of a new home. An area or label
  that HA lacks is created under its ID even when another one is called like that ID.
- **A device has parts.** Its connection, its name, area and labels, and its identifier are applied apart, since each can
  wait or fail alone. What identifies them is the address, so another identifier for the same address changes nothing in HA.
  The connection is removed first, so that HA remembers the rest.
- **What HA does not have is not set back.** A device or entity removed from the contract while HA
  does not know it is done with: waiting for it would never end for a retired one. If it returns, HA
  brings back the name and area it remembers.

How finely `changes` compares:

| Section                                    | Unit                                               |
| ------------------------------------------ | -------------------------------------------------- |
| accounts, areas, labels, devices, entities | each field of each item; each setting of an entity |
| automations, scripts, scenes               | the whole entry, by its ID                         |
| environment, http                          | the whole section                                  |
| integrations                               | each setting, and the names of the secrets         |

What a removal from the contract does:

| Removed                   | In HA                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------ |
| Account                   | Deactivated, never deleted: its user ID and person link remain, HA ends its sign-ins |
| Area, label               | Deleted                                                                              |
| Automation, script, scene | Deleted                                                                              |
| Device placement          | Its declared name, area and labels go back to HA's default; the device stays         |
| Device, integration       | Its config entry is removed; adding it back means connecting it again                |
| Entity setting            | Back to HA's default; an entity ID stays, because others refer to it                 |
| A whole section folder    | Nothing: the section is no longer managed. An empty document removes all             |

### Record

- `/config/ha_panel/data/.applied.json`, written only by `store.py`: the contract last merged, each
  applied item with its value, and the HA release series last accepted by a new home or an administrator.
- The recorded contents answer whether the contract changed and what changed. A hash of them is
  computed when compared, never stored: it would be a second copy of the same fact.
- Secrets are recorded only as salted `scrypt` hashes, to notice a changed one. HA keeps its own
  password hashes under `/config` too. `run` reads `credentials.json` when it applies an item that
  needs a secret, and keeps nothing.
- When HA had no owner at this start (`created` or `missing`), HA is new or was reset, so the
  recorded items are ignored and everything is applied again. The test is the owner, not whether
  onboarding is complete: a new HA release may add an onboarding step to an existing home.
- A record that names a section the panel does not know comes from an older format. It is refused as a whole and left
  as it is, and nothing is applied: its items must not be mixed with the present ones.
- Change-driven sections neither read nor change the earlier `.applied-desired.json`. Only the
  environment section still uses it. The first start with the new record
  applies the whole contract and removes nothing. What it replaces goes to `data/.conflicts/`.
- A stored section in an older format is replaced by the whole contract, and the file goes to
  `data/.conflicts/`. Accepted on 2026-12-24 as an exception to refusing old data: the contract is
  the source of the section, and nothing of the old file is read into the new one.

### Export

HA may differ from what the panel stored, so an export reads the actual values back for accounts,
areas, labels, devices, entity settings, integrations and the proxy. An item that is still pending
exports its stored value. An object the contract or panel never declared is not exported, except in
automations, scripts and scenes: HA's editor is where they are written, so every entry of its file is exported,
with the changes that are still pending. An entry without an ID of its own cannot be, and is named in `not-exported.json`. An area that an exported device or entity refers to is exported
too, though it was made only in HA: a home made from the export could not apply the reference without it.
Every label is exported, also one made only in HA that nothing has. So is each device and entity that has a
label, with its labels only, though nobody declared it: labelling in HA is how an administrator gives a
device or entity its part, and a home made from the export then gives it the same labels. That includes the
entity of an automation, script or scene. Nothing else made only in HA is: not another device or a setting
nobody declared, nor an area that only an automation names.

The entity ID of every entity of an exported device or entity setting is exported as well. HA derives an ID
from the names of the device and its area at the moment the entity registers, so a rebuilt home could get
another one, and automations and the floor plan would refer to nothing. Left out are an entity whose unique
ID another home would not have, labels included, and an ID that a pending item wants. An entity the home had
and lost is left out when nothing but its entity ID is declared; with any other setting it stays, as somebody
wrote that.

A full export also has `export.json`: when it was made, and the contract the home merged last as its `base`. For
`environment` that is the revision of its files. An entry of YAML that means the same as in the base has the base's
words, so that a comment is no change. [import_export](contract.md#import_export) tells from the base what was changed in the home
and merges that into the present contract. A home whose record cannot be read exports no base, and says why.

### Entities HA does not have

A setting of an entity HA does not have waits and is no failure: the entity may be switched off. So that a
retired one is not kept for ever, a Repairs issue names these entities and says where to remove their
rules, in the Entity Manager. Nothing is removed by itself, except on export as above.

| The entity                              | The issue comes                                                           |
| --------------------------------------- | ------------------------------------------------------------------------- |
| Had its settings applied and is removed | Within `retry_seconds`, as an integration that reloads removes it briefly |
| Has not appeared yet                    | `unseen_seconds` after HA started                                         |
| Is unavailable but still registered     | Never                                                                     |

There is one issue for each of the first two. It goes once the entity returns or its rule is removed. One that
was ignored stays ignored until another entity is missing.

### HA upgrades

The new container starts on the same `/config`. The record is there, onboarding is complete and the
contract is unchanged, so nothing is applied and no edit is lost.

| After the upgrade                      | `ha_panel`                        | The administrator sees     |
| -------------------------------------- | --------------------------------- | -------------------------- |
| The release series is in `tested.json` | Works as usual                    | Nothing                    |
| It is not                              | Shows pages, writes nothing to HA | A Repairs issue to confirm |
| `ha_panel` cannot start                | Raises an error and stops         | HA's setup failure notice  |

- HA itself always keeps running.
- The pause belongs to `run`, not to an item: while paused it tries nothing, on no event or timer.
  Contract changes and panel saves are still stored and pending, and `onboard` does nothing. Confirming
  the issue in Repairs accepts that release series and applies what is pending; so does a panel release
  that lists it. From then on an untested series only has a warning.
- A new installation is not paused: it has no edits to lose, and without its proxy settings the
  administrator may be unable to sign in and confirm. It accepts the series it was made with. New is a
  home without an owner, or one whose first onboarding was interrupted before the record existed.
- Going back to an older HA needs a backup of `/config`. The record returns with it, and the next
  start compares it with the current contract.
- Issues are raised once HA has started, so that an automation that forwards them is listening. HA
  offers no sign that automations listen, so `ha/home.py` waits `report_seconds` after the start.

### Tests and guards

- The fixed functions and their parameters equal the list above; runtime modules import no startup
  module; no section module watches HA or retries; only `ha/onboarding.py` names an onboarding step
  or request.
- A repeated start with an unchanged contract calls nothing in HA. Each change and removal is tested
  with an edit made in HA beside it, and with an interruption before the record is written.
- `mise run compat` covers an installation on an empty `/config`, and an upgrade from the
  previous release that keeps edits made in HA, in the stable and beta images. The upgrade is left out
  while the latest tag is a release that takes no contract.
- [The regression list](regression.md) holds the cases that need a real Home Assistant, and which of
  them a change calls for.

### Steps

Each step is reviewed on its own, and updates the module list and storage policy in `AGENTS.md`, the
[ownership table](ownership.md) and the guard inventory for what it adds.

1. Section definitions that need no running HA, the contract format and `check` (done).
2. The record, `changes`, `Pending` and `run`, with the accounts section (done).
3. The other sections one by one, each with its removal and its export from HA (done).
4. `onboard`, the pause after an upgrade, issues raised only once HA has started, and the
   `compat` cases (done).

The configuration repository then moves to the contract, adds `preflight` and the notification
automation, and drops its setup script.

## Boundaries

Three parts: the frontend, the backend and Home Assistant. Each pair meets in
one place, so a change in one part stays there.

### Frontend and backend

- The frontend shows and edits. The backend validates, stores, applies
  configuration to Home Assistant and holds credentials. Only the backend
  changes Home Assistant; the frontend reads live data from it directly.
- They share only the panel API: the paths under `/api/ha_panel/`, the
  `ha_panel/` messages and the document formats they carry. The backend is the
  authority on validity and permission; frontend checks only help the user.
  Every signed-in user may read the environment and entity-manager sections, and ask which
  entities they can switch and switch them, as far as Home Assistant permits it to them. The
  other sections and messages are for administrators.
- In the frontend only `src/backend/` names a path or message. In the backend
  only `api.py`, `controls.py` and `distribution.py` do, and their handlers know no Home
  Assistant object.
- API messages carry the panel's own terms, never a Home Assistant object.

### Panel and Home Assistant

The panel states what it needs in its own terms, and one compatibility layer
on each side gets it from the running Home Assistant: `src/ha/` in the browser
and `integration/ha_panel/ha/` in the backend. Beside them only the entry
points Home Assistant itself calls know it: `src/main.tsx`,
`integration/ha_panel/__init__.py` and `integration/ha_panel/repairs.py`. The layers know the panel's
terms; nothing else knows Home Assistant. No Home Assistant field, event,
command, exception or object crosses the boundary. When Home Assistant changes
how a capability works, only the layer changes.

| Side    | Interface                   | Asks for                                                                                                      |
| ------- | --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Browser | `session`                   | user ID, administrator, dark mode, openable pages                                                             |
| Browser | `home`                      | entities with their value, names, placement and settings; area and label choices; descriptions of automations |
| Browser | `history`                   | the samples of one entity over a range                                                                        |
| Browser | `health`                    | problems, updates, backup times and sources that could not be read                                            |
| Browser | `channel`                   | the signed-in connection `src/backend/` sends requests and receives messages through                          |
| Backend | `read`                      | every object of one kind the home has                                                                         |
| Backend | `ensure`                    | one wanted object; answers applied, waiting or failed with a reason                                           |
| Backend | `drop`                      | the counterpart of `ensure`; an account is deactivated, and one already gone is no error                      |
| Backend | `look`                      | one wanted object as the home has it, or nothing                                                              |
| Backend | `belongings`                | the entity ID of each entity of one wanted object, or each device and entity that has a wanted label          |
| Backend | `switchable`                | the entities among those asked for that a user can switch on and off now                                      |
| Backend | `unfinished`                | whether an interruption left one object half made, so that it is made again                                   |
| Backend | `onboarded`                 | whether HA's first-run setup is complete                                                                      |
| Backend | `watch`                     | a call when objects of given kinds change and once Home Assistant started; returns the cancel                 |
| Backend | `report`                    | a section's failures shown to administrators; none clears them                                                |
| Backend | `release`, `report_release` | the home's release series and those tested; the warning about it, which an administrator can accept           |
| Backend | `serve`                     | pages and API handlers; a handler gets the user ID, the administrator flag and the content                    |

- Browser results are loading, ready or failed with a reason. The browser
  interfaces only read. Their types are in `src/core/`: `session.ts`,
  `entity.ts`, `registry.ts`, `history.ts`, `health.ts` and `channel.ts`.
- Backend kinds are owner, area, label, device, entity, account, connected device, broker, proxy,
  switched entity and YAML document. `wanted.py` declares them, and `serving.py` what `serve` offers; each has one entry in the
  layer's registry of kinds.
- The layer uses Home Assistant's documented interfaces. A capability without
  one is listed here for a decision before it is used:
  - Proxy settings (`ha/proxy.py`): Home Assistant documents only its settings
    page. The panel uses the store behind that page. Accepted on 2026-12-22:
    without it every reinstall needs the setting made by hand.
  - Onboarding: Home Assistant documents no way to complete it from an
    integration. The panel uses the interface HA's own wizard uses, only in
    `ha/onboarding.py`. Accepted on 2026-12-23: without it every new
    installation needs the wizard by hand.
  - Automation descriptions (`src/ha/automations.ts`): Home Assistant documents no way
    to read an automation's configuration. The panel uses the `automation/config` message
    of HA's own pages, only for the description. Accepted on 2026-12-27: without it the
    page cannot say what an automation does.
  - Entity dialog (`entityPath` in `src/ha/devices.ts`): Home Assistant documents no address for the settings of
    one entity. The panel links to the one HA's own frontend writes while that dialog is open.
    Without it the link would lead to the list of all entities.
- Every operation is idempotent: repeating it reaches the same result, and an
  object already as wanted is not written. This holds for the panel API too.
- Reasons and logs never contain a password or key.
- Stored documents are the panel's own format, also where a field has a Home
  Assistant name (`area_id`, `hidden_by`). The layer translates them.

Moved so far, each step deleting the old code and tightening the guards:

- [x] Backend areas, labels, devices, entities, accounts, integrations, proxy, YAML documents and the tested-release check.
- [x] Backend `serve`: the panel API and pages.
- [x] Browser `channel` and `src/backend/`.
- [x] Browser `session`, `home`, `history` and `health`.

## Data

Code and data are separate. Changing data never needs a new build.

- All data the panel saves is kept in one panel data store in Home Assistant,
  so it can be found, backed up, upgraded and removed as a whole. Each subpage
  has a section in it; no subpage keeps data elsewhere.
- Administrators save from the panel. Home Assistant refuses a save from
  anyone else.
- The configuration repository provides the title and user-to-subpage table in
  `/config/packages/ha_panel.yaml`. The integration registers both panels.
- The package keeps replaceable integration and frontend code under
  `/config/ha_panel/code/` and all persistent panel data under
  `/config/ha_panel/data/`. The only package entries outside the directory
  are the YAML file and the link `/config/custom_components/ha_panel` pointing
  to `../ha_panel/code`.
- Deployed intent: the optional `ha_panel.contract` setting names the read-only
  directory of the [contract](#contract) that the configuration repository
  supplies. Its `desired/` has one folder per store section with the
  section document and asset names. At startup the integration validates each section. It applies
  only what changed, as [What is reconciled](#what-is-reconciled) defines; the `environment` section is
  replaced whole when its package revision differs from the one last applied, recorded in
  `data/.applied-desired.json` alongside the applied content revision. A displaced edit is preserved
  as a zip in `data/.conflicts/`, whose `about.json` says why. Repairs and Settings show when and why it
  was kept and each value that is another one in HA now, until an administrator deletes the copy in
  either place. The issue itself names no value, as every signed-in user can read issues; the form of
  its fix does. Exporting does not delete it. A section that fails validation is reported
  independently and retried at the next startup.
- Integration credentials: the contract's `credentials.json`. It is read on
  each reconcile and never enters the store, the desired tree or an export. The export
  includes `secrets-required`, listing credential references only. A full export reports
  unreadable sections in `export-errors.json` and includes all readable sections. Options of a
  declared device that the panel does not know are named, without their values, in `not-exported.json`
  and in Settings; so is a passive scanning mode nobody declared. The file name carries the local export time and the commit the panel was built from.
- Data and images are read by authenticated HA HTTP requests under
  `/api/ha_panel/`. Administrators save with `If-Match`; missing headers
  return 428, changed revisions return 412. Comparison and atomic replacement
  occur under one lock. A WebSocket collection refreshes viewers after saves
  and reconnects. Unsaved drafts retain their original revision.

## Environment subpage

A floor plan with live entity markers.

- Data: `data/environment/` holds the floor plan image and
  `layout.json`, which names the floor plan image in the same folder and
  places entities on it. Its format is homedash-glance's `homedash.layout`
  contract (a copy is in `contracts/homedash/`), so homedash-glance shows
  the same file:

  ```json
  {
    "floorplan": { "file": "floorplan.webp", "width": 888, "height": 598 },
    "items": [
      {
        "id": "living",
        "name": "Living room",
        "x": 0.42,
        "y": 0.31,
        "refs": ["sensor.example_temperature", "sensor.example_humidity"]
      }
    ]
  }
  ```

  `x` and `y` are fractions of the image width and height, from its
  top-left corner, and a marker is centred on its point; the image is
  shown whole at the declared size's aspect. `refs` are entity IDs; each
  entity belongs to one marker. Replacing the image or the JSON and
  redeploying changes the page; nothing is rebuilt. When the loaded image
  has another size, the page says so, and an administrator's Save includes
  the new size.
- No layout yet is a normal state, as on a fresh installation: the page shows
  an empty canvas. An administrator uploads a floor plan image there; the
  image and a first layout with no markers, sized from the image, are saved
  together. Saving a layout removes the section's images it no longer names.
- A marker with several refs is one map location: it displays the first
  as the primary value above up to two more readings in order. A +N badge
  counts any remaining readings. Its preview shows every reading with its
  own 24-hour trend, and the detail charts share one time range and
  cursor. A marker placed by the editor gets an ID derived from its
  entity ID.
- Every viewer can choose Small, Medium or Large floor-plan labels from the
  display toolbar. Small is the default. The setting changes label typography,
  icons and padding in the current Environment view session; marker coordinates
  and authored layouts remain the same. It requires no administrator privilege.
  Going back restores it, as every view choice; nothing saves it for a new visit.
- Everyone sees the deployed layout. A marker's look depends on its entity
  (a value with unit, an on/off icon, home or away). Floor plan and List
  show a 24-hour history preview on hover. Clicking opens the [entity dialog](#entity-dialog), which has
  the history with 1-hour, 24-hour, 3-day, 7-day and 30-day ranges. Home Assistant's recorder
  supplies the data through its history stream. For ranges of 24 hours and longer,
  entities with long-term statistics draw HA's statistics means (5-minute for 24
  hours, hourly beyond), refreshed every five minutes; other entities and the
  1-hour range draw recorded states. Numeric readings join with straight lines.
  The detail chart cursor moves from one recorded point to the next, the nearest to the pointer, and
  shows its time and value; on a timeline it shows when the state under the pointer began. Charts that
  share a cursor each show their own nearest point. HA records a state when it changes, so a steady
  reading has few points. Time without recorded data stays blank.
- Entity discovery includes every runtime domain. The binding layer reads
  available HA metadata and interprets numeric, categorical and binary
  values. Known device classes may add visual enhancements; an unrecognized
  domain or class still displays its value and can be placed or queried for
  history. Enum labels preserve their original text. Unexpected binary labels
  remain categorical. History messages are validated at the data boundary;
  a range containing both numeric and categorical readings uses a timeline
  so every recorded value remains visible. The editor rechecks entity
  existence when applying an operation.
- List shows the entities of the floor plan that have a room and defaults to Room
  grouping. The Group by control also offers Type, Device, Tag, Marker and
  None. Search matches entity names, IDs and group names. Type comes from
  current device-class or domain metadata. Room uses the entity's area, or
  its device's effective area. Device uses the entity registry association.
  Tag combines the labels assigned to the entity, its device and effective
  area, deduplicated by label ID. An entity can appear under multiple tags.
  Marker follows the authored layout. Entities of an unknown kind remain
  visible, and None preserves layout order. Registry collections refresh
  from HA on registry update events and reconnect; a failed registry request
  reports incomplete group metadata without hiding readings.
- The Room view shows every live entity that has a room, including entities
  outside the authored floor plan, grouped by the same effective area rule
  as List. An entity without a room is not shown; Entity Manager lists it. When
  the areas cannot be read, every entity stays visible. Search and history use the
  same readings as List. Room switches between cards (each room's readings
  grouped by device) and the List table. Values use HA's own state formatting
  (`hass.formatEntityState`) when the host offers it.
- Administrators hide or show an entity from the Room views; this edits the
  same panel visibility rule as Entity Manager, saved with Save. "Show hidden"
  shows hidden entities dimmed in their own device group.
- A visited subpage stays mounted while another is open, so it keeps its view
  state within the panel element.
- Room History follows Room and precedes List. It reads all current HA
  entities that have a room and groups them by the same effective room and type rules, creating
  separate charts for distinct units. Compatible numeric histories share a
  scale and legend; categorical or mixed histories have individual timelines.
  Missing history stays blank. A single range control selects 1h, 24h, 3d,
  7d or 30d for the entire view, initially 24h. Cards near the viewport
  subscribe through the existing entity-and-range history collections.
- Administrators (`hass.user.is_admin`) get an edit mode:
  - a list of every entity, of any domain, searchable by name, entity ID,
    area and device, filterable by placed and not placed;
  - placing an entity by dragging it onto the plan or by choosing it and
    clicking the plan; moving and removing markers;
  - a marker inspector for names, drawing order and ordered readings.
    Select a marker, then select an entity to add or transfer it. Select an
    unplaced entity to replace a reading in place, including a missing one.
    Clear the name to use the primary reading's name. Moving a reading to
    the first position makes it primary;
  - dragging an entity onto a marker transfers it. Drag a reading from
    the inspector onto the image to split it out, or choose Split and tap
    the destination. Moving a marker moves the entire group. Removing
    the last reading removes its marker;
  - a draft kept only in that browser, invisible to other users. Undo and
    Redo treat each marker drag as one change. A dot on Save marks unsaved
    changes, and leaving the page warns until they are saved or reset. Reset
    restores the saved layout;
  - Save persists the complete layout and exits edit mode on success. Failed
    and conflicting saves preserve the draft and leave edit mode active. Load latest asks before discarding the draft.
    Export downloads the saved section, `layout.json` with its floor plan, as
    a zip laid out like the desired directory; it is unavailable while the
    draft has unsaved changes.
- Markers whose entity no longer exists are hidden for viewers and flagged in
  edit mode.

### Entity dialog

Floor plan, Room and List open the same dialog about an entity, or about all entities of a marker.

- **Controls** are the upper part. They are there only for entities that the user can operate; for
  any other entity, and for a user who may not control it, the dialog has no such part. Each entity
  has a row with its state, the time of its last change and a switch. On and off have different
  colours, there and in the history. The switch shows the state
  Home Assistant reports, so it moves once that changes. A failure is shown in the row.
- **History** is the lower part. It scrolls; the controls stay in place.
- **Device settings** opens Home Assistant's own page of the device, for administrators, who alone
  can open it. A marker with several devices lists them; without a device there is no link.
- An entity can be switched when its domain declares the actions `turn_on` and `turn_off` in Home
  Assistant for an entity with its features, so a new kind of entity needs no change here. Scripts
  are left out, since the panel never runs one, and so are cameras, climate devices, media players
  and water heaters, whose states are not on and off.
- Home Assistant's own permissions decide who may switch. The backend checks them when the dialog
  opens and again when it switches, and calls the action as that user.
- Switching is an action of the user, not configuration: nothing is stored, and it also works while
  the panel waits for an administrator to accept an untested release.

### HomeDash upgrades

The [adapter](../src/pages/environment/adapters/homedash.ts) owns the file
name, decoding, validation and encoding. The panel supports HA entity IDs
as references. HomeDash accepts a wider range of references. The adapter
retains unknown JSON properties with their document, image or marker.
Editor operations use normalized points, stable marker IDs and ordered
members. Live readings and missing status come from HA. Image dimensions
reported by the browser affect the export without changing draft history.
HomeDash hides pins on a size mismatch. The panel keeps them visible at
the declared aspect so the administrator can correct the dimensions.

Run `mise run check:contracts /path/to/homedash-glance` against the
intended checkout. Set `HOMEDASH_GLANCE_ROOT` to include this comparison
in `mise run check`. JSON comparison ignores formatting and object key order.
Other contract files must match byte for byte. Without a checkout, the
test suite uses the vendored samples and vectors.

When upgrading, refresh the copied contract directories from the owner,
record the source revision in [the contract notes](../contracts/homedash/README.md),
then run the checks. Keep format conversions inside the adapter. If a new
feature changes what a marker represents, extend the model and editor
explicitly before enabling that feature. The panel supports one contract
version at a time.

## App Devices subpage

App Devices appears between Environment and Settings. It is a live,
read-only view of devices registered through HA's Mobile App integration.
The device registry identifies those registrations through the integration
namespace in its identifiers; discovery does not depend on enabled sensors
or device names. The registry model resolves the associated entity IDs, and
the existing state subscriptions provide their current readings. The device
registry also supplies the device name, manufacturer, model and reported OS
version when available.

For administrators each card has a link to Home Assistant's own page of the device.

Each device has a card with its available battery readings (identified by
runtime device class), latest entity update and expandable other readings.
Unrecognized entities remain visible and a registered device without enabled
readings still has a card. The update timestamp describes HA entity data and
does not establish live device connectivity. Registry changes and entity
state updates refresh the view. The preview supplies invented registrations
and states through the existing examples and registry collections.

## Automations subpage

Automations is registered at `/ha-panel-automations` with `require_admin: true`,
because HA's own automation pages are for administrators. It is a live
table of every automation HA runs, from `automations.yaml` and from packages, with
its description, status, last run, area and labels. The panel visibility rules apply.
Choosing a name opens HA's own page for it: the editor by unique ID, which HA
turns into its read-only view for an automation it cannot edit, or that view
directly for one without an ID.

An administrator enables and disables an automation with the switch that begins its row, through the
same path as an entity's switch in the [entity dialog](#entity-dialog). HA keeps that choice, also
over a restart; it is no part of the configuration or of an export. Disabling one stops its running
actions, as in HA. An unavailable automation has no switch. The panel never runs or edits one.

The description comes from HA's `automation/config` message, an
[accepted exception](#panel-and-home-assistant). If HA changes it, the page says that information is missing and shows the rest.

## System Health subpage

System Health is registered at `/ha-panel-system-health` with `require_admin: true`,
because HA offers discoveries and backups to administrators only. It answers one
question: what needs action now. It is live and read-only, stores nothing, and
every item links to HA's own page for it.

- **Needs attention:** repairs that are not ignored, integrations that failed to
  set up and are not disabled, YAML integrations HA could not set up, and failed
  sign-in attempts. HA itself raises a
  repair for a failed automatic backup and for an integration that needs a new
  sign-in, so the page takes both from there and decides neither again. HA Panel's
  own configuration problems are repairs too.
- **Updates:** the `update` entities HA reports as available, under the panel
  visibility rules. HA Core itself appears only where HA provides an entity for it.
- **Discovered:** what HA found and offers to set up, from any discovery source.
- **Backup:** the last successful, last attempted and next automatic backup, from
  the entities of HA's Backup integration.

HA keeps failed sign-ins only as one notification that the next one replaces, so
this is a hint and not a security record. Titles use HA's English texts and fall
back to HA's identifiers. An empty section is called empty only once every source
has answered; a source that fails is named with its reason. A backup time that
cannot be read is shown as unknown, never as a backup that did not happen.

## Entity management and reproducible deployment

Implementation checklist. Follow the mandatory runtime discovery, transport
independence, reconciliation and persistence rules in [AGENTS.md](../AGENTS.md).

### Phase 1 — Entity Manager

- [x] Show devices with their entities below them, child devices under their parent, and entities without
      a device at the end; group entities by any field instead. A device without entities is listed too.
- [x] Edit the name, area and labels of devices, alone and in bulk, as declarations in the `devices` section.
- [x] Choose existing labels for a row, a selection or as a filter. New labels are declared in the configuration.
- [x] Choose the columns.

A row shows and is filtered by its own labels only; the details of an entity list those of its device
separately. A label filter finds what has any of the chosen labels. Selecting a device selects the device
alone: its labels are not those of its entities. What a filter hides is no longer selected.

The details link to Home Assistant's own page of the device and dialog of the entity, in another tab while
changes are unsaved. Changes wait for Save, except the chosen columns: these apply at once, are the same for all
administrators, and live in the panel data store as the `views` section. That section is local to the
installation: no contract may declare it, and neither the export nor the configuration status has it.

A device is declared by a reference that finds it in another home too. The backend says which it has; a
device without one, such as a service whose only identifier is that of its config entry, cannot be changed
here. An empty list of labels or a null name saved in the panel takes away what was set in HA; once applied, neither is exported.

- [x] Add an administrator-only standalone Entity Manager page.
- [x] Discover all entities, including hidden, disabled and unavailable entries,
      and runtime entities without registry entries.
- [x] Support search, sorting, grouping and filtering by integration, device,
      area, entity type, label and status.
- [x] Add individual and bulk panel visibility controls, defaulting new entities
      to visible; apply the same policy across panel views.
- [x] Display and edit supported HA entity settings, including name, ID, icon,
      area, labels, HA visibility and enabled status; support applicable bulk edits.
- [x] Display live state and attributes, unresolved references and failures.
- [x] Verify discovery, registry changes, reconnect and administrator permissions.

Entity Manager stores only authored rules under the existing panel data store
(`/config/ha_panel/data/entities/entities.json`). A registered entity is named by HA's domain, integration
platform and unique ID, `<domain>/<platform>/<unique ID>`. Where that starts with a secret, as a phone's sensor does with its
webhook ID, the name has the device's identifier in its place, as in `example-phone/battery_level`;
`src/ha/registries.ts` and `integration/ha_panel/ha/entities.py` translate. A runtime-only entity is named by
its entity ID. HA remains the source of current registry metadata and live state.
The integration applies requested HA settings once, as
[Startup and deployment](#startup-and-deployment) defines, and waits for entities
HA has not discovered. Visibility is evaluated from the current references across panel views.
Local tests cover discovery, rename, reconciliation, conditional saves and navigation. Backend
verification on the test HA deployment passed; browser verification passed.

### n8n integration

The governing specification is the n8n service's README in the
configuration repository. Its linked `sources.md` and contracts define
sensor collection, metadata and output behavior. Its
`Distribution configuration` section owns the native
`values.distribution` format. Read them before changing
this integration. Changes to n8n or its contracts require its owner's
explicit permission.

Entity Manager edits supported HA metadata through authenticated HA
administrator interfaces. The panel data store owns panel-specific visibility
and requested HA settings. Distribution rules belong to the configuration repository and take
effect through its installation workflow. Ha-panel is an editing interface
for those declarations and a reader of n8n's published status.

The integration reads n8n's schemas and status through its authenticated,
read-only interfaces using a deployment-managed service credential. HA
authorizes the administrator-facing requests; the browser and exported
documents receive no n8n credentials. Configure `ha_panel.n8n.base_url`
and `ha_panel.n8n.token` through the configuration repository and assign
the `distribution` subpage to the intended administrators. Legacy entity-policy
files containing `mqtt` rules must be migrated before loading. The editor
reads the authenticated publication status endpoint and uses the revision
returned by the n8n validator for import provenance.

Distribution rule editing uses file import and export:

- Import only the selected n8n instance's `values.distribution` block. Keep
  the draft in memory and use n8n's declared schemas with live HA metadata
  for HA selectors. Resolve HA identities through the declared record
  references. Preserve other record kinds and rules outside the edit.
- Export just the edited block in the same format. Supply the target instance,
  source file and imported revision alongside it, outside the authored rules.
  Show which rules are affected by edits to shared selections and outputs.
- The maintainer compares the imported revision with the current source before
  replacing that block in the configuration repository. On concurrent changes, re-import and review
  against the latest configuration. Preserve all other instance values and
  use the existing Git review, configuration check, export and installation
  workflow. This requires no new command or configuration-writing service.
- Editor validation checks the draft's structure, schema and references
  available to it. The configuration repository validates the complete target instance, including
  connections and grants, before deployment. Show draft and installed revisions
  separately, and associate publication status only with the active revision.

### Phase 2 — n8n integration

- [x] Align the entity management interface with n8n's sensor and
      metadata contract.
- [x] Provide an administrator interface for importing, editing and exporting
      native distribution rule blocks, using n8n's declared
      selector and output schemas and validating references without redefining
      the distribution contract.
- [x] Display publication status and failures through n8n's supported
      interfaces.
- [x] Verify rule editing, publication status and administrator authorization
      against a deployed n8n and Dev HA.
- [ ] Coordinate the sensor source and publication migration in the configuration repository,
      subject to its specification and owner approval.

Dev HA and n8n integration checks passed for administrator authentication,
live entity discovery, valid rule validation, rejection of unresolved selection
references, publication status reads, schema reads, rejection of structurally
invalid blocks and reconnect.
Publication remains declared pending source and publication migration.

### Phase 3 — Complete configuration export

- [x] Define one declarative configuration contract for all administrator-managed
      panel settings, entity overrides, layouts and assets. Distribution rules
      already belong to the configuration repository.
- [x] Assign each authored fact one owner across ha-panel, HA and the configuration repository.
- [x] Implement complete configuration export from Settings and validate the
      exported package without including runtime inventory, states or credentials.
- [x] Track unresolved references and expose explicit reassignment or removal.
- [x] Verify an export and restore round trip (backend test; Dev check runs with the final integration test).

### Phase 4 — Deployment and continuous reconciliation

Goal: retire the configuration repository's one-shot setup script. Each step
removes one part of it, is deployed and verified on its own, and leaves one
writer per fact. The items below record what is built; [Startup and
deployment](#startup-and-deployment) is what replaces the rest. Dashboards and
panels the script creates are replaced by this panel and are deleted, never
migrated.

1. Install `ha_panel` from the configuration repository (done): the latest release archive,
   checked against its GitHub SHA-256 digest, and the `ha_panel:` YAML block.
   The configuration repository mounts the read-only `desired` tree with the registry and http
   sections; a change restarts HA.
2. Delete the script's dashboard and the floor plan copy it serves (done).
   The Home Dash package feeds a physical display and stays.
3. Move core settings and number helpers to HA's native YAML (done). HTTP
   proxy settings cannot follow: HA 2026.12 imports `http:` YAML once and
   then ignores it. Automations cannot either: their triggers expand label
   groups against the current entity registry. Both move to ha_panel with
   the areas and labels.
4. Move per-entity settings (disabled entities, automation group labels)
   and automations to ha_panel. Deferred to step 6: the entities exist only
   once their integration adds them, so they move with the integrations.
5. Add areas, labels and devices (done): `areas/areas.json` and `labels/labels.json` declare them
   by ID with name and icon, and `devices/devices.json` devices by an HA identifier or
   connection pair with name, area and labels. Only what changed is applied, as
   [Startup and deployment](#startup-and-deployment) defines. Undeclared areas
   and labels are left alone; missing devices are logged and applied when
   they appear.
   An `http/http.json` section (done) declares `use_x_forwarded_for` and
   `trusted_proxies`; an empty object leaves HA's HTTP settings alone. A
   changed setting is stored in HA's HTTP configuration and HA restarts
   once to use it. It is confirmed before the restart, so that HA does not
   ask an administrator to confirm it. A trial that HA itself recorded as
   failed is reported, not retried, until the section changes.
   Automations, scripts and scenes use HA-native `automations.yaml`, `scripts.yaml`
   and `scenes.yaml` in the HA configuration directory. The deployment must include these
   files through HA configuration. Only declared entries are changed in them, one by one, as
   [What is reconciled](#what-is-reconciled) defines, and HA reloads the file. A missing reload
   service waits until it is registered; a failed reload is retried.
   Automations stay plain YAML in the deployment: HA 2026.12 entity-target
   triggers (such as `battery.level_crossed_threshold`) accept a `label_id`
   target that HA resolves at run time, and the entities section puts
   the label members in. They fire once per threshold crossing.
   Each reconciler reports failed objects as one Repairs issue per section,
   retries on its registry events and on save, and clears the issue on the
   first run without failures. An object HA does not have yet is waiting, not
   failed: it raises no issue, is logged at info level, and its settings apply
   when HA discovers it.
6. Add an integrations section that runs config flows for declared devices,
   with secrets read from a separate read-only input that is never exported.
   Done for ESPHome, miio and discovered devices such as Bluetooth
   thermometers: `devices/devices.json` lists devices per integration, each
   by its MAC in either case, as `{"esphome": [...], "xiaomi_miio":
   [...]}`. Each integration has one adapter that validates its devices and
   connects them; adding an integration is one adapter for its
   document and one module in the compatibility layer, each with one registry entry. Secrets come from the contract's
   `credentials.json`, keyed the same way. ESPHome: an
   optional host and port for devices mDNS cannot reach and whether the
   device may call HA actions; HA's discovery flow is confirmed, a device is
   added by host otherwise, HA's reauthentication flow gets the declared key
   and actions and the scanning mode of a Bluetooth proxy are set through the options form. miio: a required host; the
   device is added manually without the Xiaomi cloud, and reconfigured only
   when HA's host or token differs. An integration without an adapter of its
   own gets the generic one: it confirms HA's discovery flow when that asks
   for nothing, or for the key of a device declared as encrypted, and reports a form that needs other
   input. An unknown integration
   and a device ignored in HA are reported. Only what changed is applied, as
   [Startup and deployment](#startup-and-deployment) defines: a changed ESPHome key waits until HA
   asks for it, a changed address is reconfigured, `allow_actions` and `bluetooth_scanning_mode` are
   touched only when declared, and a device removed from the list loses its HA entry. Entity renames are dropped.
   The ESPHome Bluetooth adapter's child device keeps HA's name and no area.
   Disabled entities moved to the entities section. The integrations section
   declares MQTT broker and options form answers with a `secrets` list of credential
   names and reads their values from `credentials.json`. It exports the current public
   broker and options configuration from the HA config entry after successful application;
   pending configuration exports its authored intent. ESPHome exports include `encrypted: true`
   when an encryption key is required, and the scanning mode of a Bluetooth proxy, its default included.
   Repairs shows a proxy that is passive without a declaration, as Home Assistant took that from the firmware
   and sensors that need active scans then keep an old value without an error.
7. Done: HA has no configuration for accounts or skipping onboarding, so the
   `accounts` section declares each login (name, group owner, admin, read-only or
   user; exactly one owner) and passwords come from the credentials file under `accounts`. After
   onboarding only what changed since it was last applied is applied, as
   [Startup and deployment](#startup-and-deployment) defines; the
   owner keeps its group, and a declared owner other than HA's is refused. Without
   an `accounts` document no account is managed. While the section or the credentials file cannot be
   read, no account is touched and the error is reported. `ha_panel` creates the owner at the
   first start, as [Onboarding](#onboarding) says. The credentials file lives outside `/config`
   so HA backups never hold it.

Acceptance:

- [ ] Integrate the exported configuration into the configuration repository as deployment intent.
- [ ] Apply configuration during installation and after relevant HA discovery,
      registry changes and reconnects, independently of discovery order.
- [ ] Support fresh installation, existing deployments, missing entities,
      additions, removals, renames, replacements and newly introduced integrations.
- [x] Report applied, pending and failed configuration; safely retry recoverable
      failures and preserve unresolved authored references.
- [ ] Verify persistent storage and backup ownership, and reproducible fresh
      deployment and recovery, including MQTT publication and Matter discovery
      through HA.

## Future direction

- History graphs are drawn by one chart, `src/widgets/chart/`, from one series shape.
  A chart library would become a renderer behind it, loaded with dynamic `import()`.
- If HomeDash's frontend also uses React, shared modules (binding, widget
  host, chart) may later move into a package both projects use.

## Fact ownership

| Fact                                            | Owner                       |
| ----------------------------------------------- | --------------------------- |
| Panel code, subpages, shared components         | this repository             |
| Which release is installed: always the latest   | configuration repository    |
| Panel registration                              | ha_panel integration        |
| User-to-subpage table, keyed by account name    | configuration repository    |
| Floor plan image and layout                     | panel data store in HA      |
| Entity visibility and requested overrides       | panel data store in HA      |
| Last applied package and content revisions      | panel data store in HA      |
| Contract format and its validation              | this repository             |
| Contract contents, preflight and seed files     | configuration repository    |
| Preserved conflict versions                     | panel data store in HA      |
| Editable automation, script and scene YAML      | Home Assistant native YAML  |
| Active MQTT broker configuration                | Home Assistant config entry |
| n8n connection settings                         | configuration repository    |
| Entity names, areas, labels, hidden, disabled   | Home Assistant registry     |
| Authored distribution rules                     | configuration repository    |
| Collected entity records and publication status | n8n                         |
| The `homedash.layout` format                    | homedash-glance             |
| User IDs, states, history, registries           | Home Assistant at runtime   |
| What the user looks at, for going back          | the browser's history entry |

## Delivery

- The build produces `dist/code/`, containing the HA integration and
  `ha-panel.js`, whose element is `hapanel-root`. Main and standalone URLs are
  `/ha-panel`, `/ha-panel-settings` and `/ha-panel-entity-manager`. The panel uses the single YAML title.
- Releases publish the code package with a SHA-256 checksum. The archive
  root is the integration directory, mounted read-only as
  `custom_components/ha_panel`; the data directory is HA's
  `ha_panel/data/`, independent of where the code sits. `mise run package` builds the same archive from the working
  tree for testing, versioned `0.0.0-dev+<commit>` (`.dirty` with uncommitted
  changes). The configuration repository pins no version: each export takes the
  latest release, and a local build only when told to. Installation replaces code only and preserves the data directory.
  The module URL incorporates its content hash to invalidate browser caches.
- Home Assistant is not pinned. Each release lists the HA release series it
  was tested on in `integration/ha_panel/tested.json`. On another series the
  integration still loads and raises a Repairs warning, which clears once an
  installed release lists that series; an upgraded home is [paused](#ha-upgrades) until then or until an
  administrator accepts the series. The compatibility workflow, on every push to master and weekly
  (`mise run compat`) tries a new installation and an upgrade in the stable and beta images; a
  pass adds the series to the list in the next release, a failure gets a fix.

## Tooling

- The project brings its own tools. `bin/npm` runs npm with the node and Python that
  `mise.project.toml` pins. The first run downloads them, and mise itself through the
  generated `bin/mise`, into `.mise/`, which also holds every cache; packages are in
  `node_modules/`. Deleting the repository leaves nothing behind. The npm lockfile pins packages.
- To change the mise version, regenerate its launcher with
  `mise generate install-script --localize --version <version> --write bin/mise`.
- A machine needs only a POSIX shell, bash, git, tar, `shasum` and curl; deploying also uses ssh
  and rsync, and `mise run compat` Docker.
- Commands are the tasks in `mise.toml`; `mise tasks` lists them. `mise run setup` prepares a
  fresh checkout: it downloads mise, node, Python and the npm packages. Every other task starts
  with it, and it does nothing unless something is missing or a pinned version changed. The file declares no tool, so a
  mise on the machine installs none; it keeps only its own trust and history records.
  `bin/mise run dev` does the same without one, and without those records.
- Language and framework: TypeScript, React and Tailwind CSS.
- HA subscriptions: `home-assistant-js-websocket`, bundled into
  `ha-panel.js` because HA does not expose it to custom panels.
- Lint and format: Biome.
- Bundler: Vite. Tests: Vitest. Type check: TypeScript 7 (`tsc --noEmit`;
  Vite strips types when building).
- CI: GitHub Actions with the same tasks, through `bin/mise`. Every push runs the
  `check` task; a `v*` tag also publishes the package archive and its SHA-256 checksum.

## Development

### Local preview

Run `mise run dev` and open the local preview URL printed by Vite. Vite serves the
development-only `index.html` and the same `hapanel-root` custom element
used in production. It reloads source and fixture changes during development.

- `examples/entities.json` is the authored list of invented HA entities.
  It uses the official demo provider's entity shape (`entity_id`, `state`,
  `attributes`). `examples/data/` contains the unchanged panel data-folder
  format. Add or edit fixtures there to develop with different data.
- `examples/registries.json` supplies invented registry responses to the
  preview's official mock WebSocket implementation, including entities,
  devices, rooms and tags. The panel queries the same registry commands
  in the preview and in a deployed HA.
- `examples/system-health.json` and `examples/distribution.json` supply the invented replies for
  System Health and for n8n.
- `dev/preview/config.json` declares the preview's panel registrations,
  data folder, narrow-screen breakpoint and official provider URL.
- The [HA demo provider](https://demo.home-assistant.io/components.html)
  owns runtime entity states and generated history. Its script is loaded
  from the official demo site, so starting the preview needs internet
  access. The upstream provider follows its published release, and a
  failure to load is reported in the preview.
- The preview controls change the selected entity's state, simulated
  administrator status and theme. Resize the window to test narrow layout.
  Navigation and the settings mount use the configured panel registry.
- The demo provides generated history including initial `history/stream`
  responses. It does not push new history samples as the entity changes.
  Test that behavior, reconnects, HA login and HA permissions in Dev HA.

### Host contract

`src/ha/host.ts` declares the finite boundary used by HA and the preview:

| Host property            | Data owner and purpose                                                 |
| ------------------------ | ---------------------------------------------------------------------- |
| `hass.states`            | HA or the official demo provider, current entity states                |
| `hass.connection`        | HA or the official demo provider, used only by the compatibility layer |
| `hass.user`              | Host, current user's administrator status                              |
| `hass.panels`            | Host, configured panel registrations                                   |
| `hass.themes`            | Host, current dark-mode flag                                           |
| `hass.fetchWithAuth`     | Host, the signed-in requests to the panel API                          |
| `hass.formatEntityState` | Host, HA's own display of a state; optional                            |
| `panel`                  | Host, panel registration and authored data-folder locations            |
| `route`                  | Host, the current panel route                                          |
| `narrow`                 | Host, viewport classification                                          |

The preview adapter projects only these fields. It holds no copy of the
provider's runtime states. The panel data layer uses the real HA types and
collection library in both environments. Pages access named data hooks and
the shell's validated page data; widgets receive typed props. A new data
capability requires a change to the owning data module, this contract when
applicable, and tests. It must not introduce a development-only interface in
the panel or let a page access the raw connection or store.

`tests/preview.test.ts` checks the host contract, data projection, routing
and fixture references. `tests/guards.test.ts` enforces the data-layer and
production/preview boundaries. `mise run check` runs local checks and the
production build without needing the official demo site or a running HA.

### Dev HA integration

`dev/ha/` is a throwaway Home Assistant with invented entities and no
automatic device discovery. The Dev-only `ha_panel_demo` component supplies
invented Matter and MQTT registry entries and live readings without connecting
to real devices, a Matter server or a broker. Its fixtures are external to the
production build. To deploy the integration build, run:

```sh
mise run dev:deploy <ssh-host> <deployment-directory>
```

Both parameters are required. The script replaces the integration code, registers
the YAML configuration on first installation, and recreates the test container.
Initial data must be installed separately without overwriting existing files.
Assign the test HA user's ID to the desired subpages in the integration YAML
before opening the panel.
Test HA data is rebuildable and may live on the operating-system disk without
backups. Production does not use this exception.

### Production build

`mise run build` emits `dist/code/ha-panel.js` and the integration package from `src/main.tsx`. Neither
the preview entry nor its config, demo script or invented entity fixtures
is a dependency of that bundle. Production release and installation follow
the delivery process above.
