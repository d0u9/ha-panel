# Code ownership

Look here before writing a helper, a loop or a type. A second caller of
something without a row adds the row and its owner in the same change.

| To do                                                                       | Use                                                                                                                                                        | Do not write                                                        |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Read, conditionally write and notify panel data                             | `integration/ha_panel/store.py`, `integration/ha_panel/api.py`, `src/backend/panel-data.ts`                                                                | direct files, unauthenticated image URLs or page-level requests     |
| Read or export the HomeDash layout                                          | `src/pages/environment/adapters/homedash.ts`                                                                                                               | protocol fields in components                                       |
| Query layout markers and members                                            | `src/pages/environment/layout/model.ts`                                                                                                                    | scans in components                                                 |
| Edit markers and membership                                                 | `src/pages/environment/layout/operations.ts`                                                                                                               | building modified layouts in the UI                                 |
| Convert floor plan coordinates                                              | `src/pages/environment/layout/geometry.ts`                                                                                                                 | separate projection formulas                                        |
| Read entity states                                                          | `useEntity`, `useEntities` and `useAllEntities` in `src/ha/home.ts`                                                                                        | a cached copy of states                                             |
| Read current entity bindings for Environment views                          | `src/pages/environment/usePlacedEntities.ts`                                                                                                               | resolving the same marker bindings separately in each view          |
| History, statistics, registries                                             | `hass.connection` websocket commands                                                                                                                       | a second websocket, REST calls, a stored token                      |
| Subscribe to HA data                                                        | `getCollection` from `home-assistant-js-websocket`                                                                                                         | reference counting, grace timers or reconnect handling by hand      |
| Call a Home Assistant service                                               | a `Kind` in `integration/ha_panel/ha/`, asked through `Home.ensure`                                                                                        | service calls from the browser or a feature module                  |
| Switch an entity, or say which ones a user can switch                       | `useSwitches` in `src/backend/use-switches.ts`, over `integration/ha_panel/controls.py` and `integration/ha_panel/ha/switches.py`                          | lists of switchable domains, permission checks in a component       |
| Ask the backend one question whose answer several components share          | `sharedAnswer` in `src/backend/shared-answer.ts`                                                                                                           | a loader, its error log and its empty answer per question           |
| Observe frontend HA updates                                                 | `src/ha/hass-store.ts` through the hooks in `src/ha/home.ts`                                                                                               | rerendering the React root for every HA update                      |
| Identify the current user                                                   | `useUser` in `src/ha/session.ts`                                                                                                                           | user lookups by name                                                |
| Mount the panel from HA or local preview                                    | `src/ha/host.ts` (`PanelHost`, `HassSnapshot`)                                                                                                             | a second host contract or provider-specific page API                |
| Read entity existence at action time                                        | `useEntityExists` in `src/ha/home.ts`                                                                                                                      | reading the raw HA store in a page                                  |
| Interpret a Home Assistant state                                            | `toEntity` in `src/ha/entity.ts`, giving the `Entity` of `src/core/entity.ts`                                                                              | type inference and HA state comparisons in renderers                |
| Tell whether a value or an entity is on                                     | `isOn` in `src/core/entity.ts`, `entityOn` in `src/binding/state.ts`                                                                                       | comparisons with state texts                                        |
| Validate incoming history stream messages                                   | `src/ha/history.ts`                                                                                                                                        | wire-format assumptions in pages or charts                          |
| Keep an unsaved draft of a section's document and save it                   | `useDraft` in `src/data/use-draft.ts`                                                                                                                      | draft, version and save state in a page or another hook             |
| Declare a device's name, area and labels from the panel                     | `src/data/device-rules.ts`, `useDeviceEditor` in `src/data/use-device-editor.ts`                                                                           | HA registry writes from the browser                                 |
| Learn what a declaration can name a device by                               | `device_references` in `integration/ha_panel/ha/registries.py`, `src/backend/use-device-references.ts`                                                     | references guessed from what the browser knows of a device          |
| Keep the columns administrators chose for a table                           | `integration/ha_panel/views.py`, `useColumns` in `src/data/use-columns.ts`                                                                                 | browser storage or another section                                  |
| Lay out devices, entities and groups as lines of the table                  | `src/pages/entity-manager/lines.ts`                                                                                                                        | filters or nesting in components                                    |
| Choose labels for a row, a selection or a filter                            | `LabelPicker` in `src/pages/entity-manager/LabelPicker.tsx`                                                                                                | another label list                                                  |
| Show a checkbox that can stand for several things                           | `Checkbox` in `src/pages/entity-manager/Checkbox.tsx`                                                                                                      | `indeterminate` set in a component                                  |
| Say what "enabled", "HA visible" and "Panel visible" declare of an entity   | `setEnabled`, `setVisibleInHome` and `setVisibleInPanel` of `useManager` in `src/pages/entity-manager/use-manager.ts`                                      | the setting and its value in a component                            |
| Edit and save the entity visibility policy draft                            | `useEntityPolicyEditor` in `src/data/use-entity-policy.ts`                                                                                                 | per-page drafts or saves of `entities.json`                         |
| Choose a reading's text and icon                                            | `displayText` in `src/binding/state.ts`, `readingIcon` in `markers/registry.tsx`                                                                           | per-view state formatting or icon tables                            |
| Read HA entity, device, area and label registries                           | `src/ha/registries.ts`                                                                                                                                     | registry requests or lifecycle management in pages                  |
| Resolve registry membership and display names                               | `src/data/registry-model.ts`                                                                                                                               | duplicate joins or inference from entity names                      |
| Represent a named reference by stable ID and name                           | `src/core/reference.ts`                                                                                                                                    | separate group and registry name records                            |
| Discover devices registered by an integration and their entity IDs          | `src/data/registry-model.ts`                                                                                                                               | device-name conventions or registry scans in pages                  |
| Download text or a blob in a browser-selected file                          | `src/core/download.ts`                                                                                                                                     | duplicate object URL lifecycle in editors                           |
| Name an exported file by its time and panel version                         | `exportName` in `src/core/download.ts`                                                                                                                     | file names written in a page or in the backend                      |
| Read n8n contracts, revisions and publication status                        | `integration/ha_panel/distribution.py`, `src/backend/use-distribution.ts`                                                                                  | browser-held n8n credentials or local rule validation               |
| Resolve authored entity references and panel visibility                     | `src/data/entity-policy.ts`, `src/data/use-entity-policy.ts`                                                                                               | per-page hidden lists or entity-name matching                       |
| Name an entity whose unique ID starts with a secret                         | `uniqueId` in `src/data/registry-model.ts`, over `src/ha/registries.ts`; `by_device` in `integration/ha_panel/ha/entities.py`                              | the original unique ID in a document, a log or a request            |
| Apply administrator-authored HA entity settings                             | `integration/ha_panel/entity_policy.py`, over `integration/ha_panel/ha/entities.py`                                                                        | frontend-only reconciliation or registry file writes                |
| Send a request or message to the panel's backend                            | `src/backend/api.ts` over `useChannel` in `src/ha/channel.ts`                                                                                              | panel API paths, message names or the HA connection elsewhere       |
| Read an error Home Assistant rejects with                                   | `errorMessage` in `src/ha/error.ts`                                                                                                                        | guessing the shape of a rejection                                   |
| Offer a path, message or page to the frontend                               | `integration/ha_panel/serving.py` terms, served by `integration/ha_panel/ha/serve.py`                                                                      | HA views, WebSocket commands or request objects in handlers         |
| Read, change, watch or report to Home Assistant from the backend            | `integration/ha_panel/ha/home.py`, asked in the terms of `integration/ha_panel/wanted.py`                                                                  | HA imports, `hass` or HA field names in other modules               |
| Apply administrator-authored areas and labels                               | `integration/ha_panel/registry_policy.py`, over `integration/ha_panel/ha/registries.py`                                                                    | registry writes from other modules or one-shot setup scripts        |
| Apply administrator-authored reverse proxy settings to HA's HTTP store      | `integration/ha_panel/http_policy.py`, over `integration/ha_panel/ha/proxy.py`                                                                             | `http:` YAML, which HA imports once, or one-shot setup scripts      |
| Say what the login accounts are and how HA has them                         | `integration/ha_panel/accounts.py`, over `integration/ha_panel/ha/accounts.py`                                                                             | onboarding-time scripts or HTTP logins that create or reset users   |
| Compare declared items with applied ones                                    | `item_changes` and `outstanding` in `integration/ha_panel/items.py`                                                                                        | per-section comparisons                                             |
| Say which area or label an item of another section refers to                | `area_reference` and `label_reference` in `integration/ha_panel/registry_policy.py`, declared by `Items.references`                                        | keys of the registry section built elsewhere                        |
| Name an entity so that another home finds it too                            | `reference` in `integration/ha_panel/ha/entities.py`; `starts_with_secret` in `integration/ha_panel/wanted.py`                                             | unique IDs copied into a document                                   |
| Write an entity's name in a document                                        | `reference` and `name_of` in `integration/ha_panel/entity_policy.py`; `entityName` in `src/data/entity-policy.ts`                                          | references as objects, except in the hub's own rules                |
| Export what nobody declared                                                 | `Items.whole` and `Items.belonging` of the section, `belongings` of the kind in `integration/ha_panel/ha/`; `Runner.add_belongings` joins them             | registry scans or label rules in a section or the exporter          |
| Find declared entities the home does not have, and remind of them           | `Runner.absent` in `integration/ha_panel/run.py`; `integration/ha_panel/missing.py`                                                                        | lookups or issues of a section's own                                |
| Merge a changed contract into the stored sections                           | `reconcile` in `integration/ha_panel/reconcile.py`                                                                                                         | replacing a stored section                                          |
| Bring what changed between two versions onto a third                        | `merge` and `merge_fields` in `integration/ha_panel/merge.py`; a section says in `Items.sets` which fields are sets                                        | comparing before, after and present values elsewhere                |
| Bring what changed in a home into the contract                              | `integration/ha_panel/import_export.py`, from the base that `PanelStore.export_info` adds to an export                                                     | rules about sections or items in the configuration repository       |
| Apply, retry and report what is pending                                     | `run` in `integration/ha_panel/run.py`                                                                                                                     | a reconciler, retry or HA subscription in a section                 |
| Read or change the record of applied items                                  | `PanelStore.recorded_items` and `PanelStore.record_item` in `integration/ha_panel/store.py`                                                                | another file or marker                                              |
| Know when Home Assistant saved a change, before it is recorded              | `Home.when_saved` in `integration/ha_panel/ha/home.py`, used by `Runner.record_saved`                                                                      | recording at once, or a timer of its own                            |
| Let names or entity IDs change places                                       | `Runner.change_places` in `integration/ha_panel/run.py`; a section says which field is unique in its `Items`                                               | ordering or renaming in a section                                   |
| Connect administrator-declared devices                                      | `integration/ha_panel/devices.py` (registry), one `*_adapter.py` per document format; `integration/ha_panel/ha/connections.py`, one module per integration | config entry writes, IP-only setup or one-shot setup scripts        |
| Name a device in a document and say which one it is                         | `canonical` and `made_up_name` in `integration/ha_panel/devices.py`; `src/data/device-rules.ts` in the panel                                               | devices told apart by their identifier or by the case of a MAC      |
| Find a declared device's HA entry and flows; answer its forms               | `integration/ha_panel/ha/flows.py`                                                                                                                         | per-adapter flow loops                                              |
| Calculate section status and preserve conflicting versions                  | `integration/ha_panel/store.py`                                                                                                                            | per-feature fingerprints or conflict copies                         |
| Say when, why and with what values a copy was kept, and delete it           | `integration/ha_panel/conflicts.py`                                                                                                                        | reading the kept zips elsewhere, or showing their revision          |
| Tell what the home made up from what somebody chose                         | `Items.by_itself` in `integration/ha_panel/items.py`; a section says what in its `Items`                                                                   | comparing with such a value in an adapter                           |
| Read and apply editable HA YAML                                             | `integration/ha_panel/native_yaml.py` via `PanelStore.edit_entry`, over `integration/ha_panel/ha/documents.py`                                             | duplicate YAML in panel data                                        |
| Say what an integration declaration is and how HA has it                    | `integration/ha_panel/integrations.py` and one adapter per integration, over `integration/ha_panel/ha/mqtt.py` and `integration/ha_panel/ha/matter.py`     | direct config entry mutation                                        |
| Schedule a retry for a pending configuration operation                      | `integration/ha_panel/retry.py` (`PendingRetry`)                                                                                                           | per-reconciler timers or periodic polling                           |
| Add a store section a feature owns                                          | the feature module's `SECTION` and `DEFINITION`, listed in `integration/ha_panel/features.py`                                                              | feature checks inside `store.py`                                    |
| Read a section's record of applied configuration                            | `PanelStore.applied_record` in `integration/ha_panel/store.py`                                                                                             | reading an older record format                                      |
| Say what went wrong in something thrown                                     | `messageOf` in `src/core/error.ts`                                                                                                                         | `instanceof Error` checks                                           |
| Check an entity ID or take its domain                                       | `isEntityId` and `entityDomain` in `src/core/entity.ts`; `valid_entity_id` in `integration/ha_panel/wanted.py`                                             | ID patterns or splits elsewhere                                     |
| Order a list by name                                                        | `compareNamed` in `src/core/reference.ts`                                                                                                                  | name-then-ID comparators                                            |
| Show a date and time                                                        | `src/theme/DateTime.tsx`                                                                                                                                   | per-page date formats                                               |
| Keep a failing part from breaking the panel                                 | `src/core/ErrorBoundary.tsx`                                                                                                                               | `try` around rendering                                              |
| Find the message contracts an output offers this page                       | `usableContracts` in `src/pages/distribution/model.ts`                                                                                                     | scans of the catalog's contracts                                    |
| Decide who may read a section                                               | `Section.public` in `integration/ha_panel/store.py`                                                                                                        | access inferred from other section fields                           |
| Run npm, node or Python                                                     | a task in `mise.toml`, over `bin/npm`                                                                                                                      | tools installed on the machine                                      |
| Put values into a catalog text                                              | `fill` in `src/core/text.ts`                                                                                                                               | `replace` on a text's places                                        |
| Log a diagnostic in the browser                                             | `useLogger` in `src/core/log.ts`                                                                                                                           | `console` calls or an empty `catch`                                 |
| Tell the user of a shell script its result or final error                   | `result` and `fail` in `scripts/output.sh`                                                                                                                 | `echo` or `printf` in scripts                                       |
| Find entity rows by search text and facet                                   | `matchingRows` in `src/pages/entity-manager/model.ts`                                                                                                      | filters in components                                               |
| List readings as cards or as a table                                        | `src/pages/environment/list/ReadingList.tsx`                                                                                                               | a second reading list                                               |
| Read administrator-supplied secrets (device keys, passwords)                | `integration/ha_panel/credentials.py`                                                                                                                      | secrets in the panel store, desired tree or export                  |
| Say what makes a contract valid, or where its files are                     | `integration/ha_panel/contract.py`; `integration/ha_panel/check.py` is its command                                                                         | a second validation, or contract paths in other modules             |
| Mark an installation as no longer new                                       | `integration/ha_panel/installed.py`, through `create_record` in `integration/ha_panel/store.py`                                                            | another marker, or reading HA's onboarding storage                  |
| Decide whether to leave a home on an untested release alone, and accept one | `integration/ha_panel/pause.py`, over `integration/ha_panel/ha/release.py`; `Runner` in `integration/ha_panel/run.py` keeps the pause                      | release checks in a section or a second marker                      |
| Raise or clear an issue in Repairs                                          | `Home.issue` in `integration/ha_panel/ha/home.py`, which holds it until automations listen                                                                 | calls to the issue registry while HA starts                         |
| Name an item of the configuration for a person                              | `Items.title` in `integration/ha_panel/items.py`                                                                                                           | raw item keys in an issue or in the interface                       |
| Create the owner of a new home and complete its onboarding                  | `integration/ha_panel/onboard.py`, over `integration/ha_panel/ha/onboarding.py`                                                                            | a setup script, a sign-in, or edits of HA's storage                 |
| Report desired configuration that is not fully applied                      | `integration/ha_panel/ha/issues.py`                                                                                                                        | per-reconciler Repairs calls or log-only reports                    |
| Discover and present the complete entity management inventory               | `src/pages/entity-manager/model.ts`                                                                                                                        | static entity lists or separate registry joins in components        |
| Present app device live readings and latest state update                    | `src/pages/app-devices/model.ts`                                                                                                                           | guessing online or available status from device names or timestamps |
| Read the states of one domain                                               | `useDomainStates` in `src/ha/home.ts`, inside the layer only                                                                                               | filtering every state in a page                                     |
| Read every entity's name and attributes, not its value                      | `useEntityDetails` in `src/ha/home.ts`                                                                                                                     | `useAllEntities` where no value is shown                            |
| Read an automation's status and last run                                    | `useAutomations` in `src/ha/home.ts`                                                                                                                       | comparing automation states or attributes in a page                 |
| Read an automation's description                                            | `useAutomationDescriptions` in `src/ha/automations.ts`                                                                                                     | HA's configuration message in a page                                |
| Link to HA's page for an automation                                         | `src/ha/automations.ts`                                                                                                                                    | HA automation URLs elsewhere                                        |
| Link to HA's page for a device or an entity                                 | `useDeviceLinks`, `devicePath` and `entityPath` in `src/ha/devices.ts`, shown by `src/theme/DeviceLinks.tsx`                                               | HA page paths outside `src/ha/`, a button per page                  |
| Read an available update or a timestamp entity                              | `updateState` and `timeState` in `src/ha/entity.ts`                                                                                                        | comparing update states or parsing times in a page                  |
| Read HA's integrations, flows, repairs, notifications and backend texts     | `useHealth` in `src/ha/health.ts`                                                                                                                          | other subscriptions to the same HA lists                            |
| Decide what needs attention and link to HA's page for it                    | `src/ha/health.ts`; `src/pages/system-health/model.ts` words it                                                                                            | repair, update or backup rules elsewhere                            |
| Load a list HA returns whole and refresh it on its event                    | `listCollection` in `src/ha/list.ts`                                                                                                                       | per-list fetch, refresh and race handling                           |
| Load anything else from HA and refresh it on an event                       | `reloadedCollection` in `src/ha/list.ts`                                                                                                                   | a collection of its own with the same refresh                       |
| Follow a collection from a component                                        | `useCollection` in `src/ha/use-collection.ts`                                                                                                              | per-hook connection and snapshot handling                           |
| Follow a value the backend answers with                                     | `useShared` in `src/core/channel.ts`                                                                                                                       | `useSyncExternalStore` in a backend hook                            |
| Determine Environment reading group membership and ordering                 | `src/pages/environment/list/grouping/registry.ts`                                                                                                          | grouping logic in rendering components                              |
| Build room history cards from live reading groups                           | `src/pages/environment/history/room-model.ts`                                                                                                              | separate area resolution, sensor lists or unit inference            |
| Select shared history chart ranges                                          | `src/core/history.ts` and `src/pages/environment/history/HistoryRangeControl.tsx`                                                                          | per-view range presets and durations                                |
| Prepare chart intervals and compatible series                               | `src/widgets/chart/series.ts`                                                                                                                              | reclassifying history in page components                            |
| Tell chart lines apart without colour                                       | `seriesDash` in `src/widgets/chart/series.ts`                                                                                                              | dashes of a page or a legend                                        |
| Look up an entry by a key from outside                                      | `ownEntry` in `src/core/record.ts`                                                                                                                         | indexing a record with typed or received text                       |
| Read what applying a deployed section did                                   | `SectionResult` in `integration/ha_panel/store.py`                                                                                                         | parsing a status text                                               |
| Group items by a key                                                        | `groupBy` in `src/core/group.ts`                                                                                                                           | a map filled in a loop                                              |
| Add a value to a chosen list or take it out                                 | `toggled` in `src/pages/entity-manager/toggled.ts`                                                                                                         | a set or a filter per list                                          |
| Open a stream and show a failure as the collection's state                  | `openOrFail` in `src/ha/list.ts`                                                                                                                           | `try` around each subscription                                      |
| Say that no visible entity has a room                                       | `src/pages/environment/list/NoRooms.tsx`                                                                                                                   | the text in another view                                            |
| Show a dialog about an entity or a marker                                   | `src/pages/environment/detail/EntityDialog.tsx`, opened through `useEntityTrigger`                                                                         | a dialog per view                                                   |
| Say that Environment grouping information loads or is incomplete            | `src/pages/environment/list/RegistryNotice.tsx`                                                                                                            | per-view notices                                                    |
| Set how long the backend waits or retries                                   | `integration/ha_panel/timing.json`; for onboarding also `integration/ha_panel/onboarding.json`; read in `integration/ha_panel/__init__.py`                 | seconds in the code                                                 |
| Validate a runtime object envelope                                          | `src/core/record.ts`                                                                                                                                       | repeated record-shape checks in collections                         |
| Check that a value from outside is one of a few, a text, texts or a flag    | `oneOf`, `isText`, `isTexts` and `isFlag` in `src/core/record.ts`                                                                                          | `Object.hasOwn` or `typeof` checks per page                         |
| Sort table rows by a column                                                 | `src/theme/sort.ts` and `src/theme/SortButton.tsx`                                                                                                         | per-table comparators, sort selects or header click handlers        |
| Restore a view choice or a scroll position on going back                    | `useViewState` in `src/core/view-state.ts`, `useKeptScroll` in `src/core/kept-scroll.ts`; `useSort` in `src/theme/sort.ts`; `src/theme/PageScroll.tsx`     | `history.replaceState`, browser storage                             |
| Save or discard a page draft                                                | `src/theme/SaveActions.tsx`                                                                                                                                | per-page save or discard buttons                                    |
| Let the user choose a file                                                  | `src/theme/FileButton.tsx`                                                                                                                                 | a file input in a page                                              |
| Let the user switch something of the home on or off                         | `src/theme/Switch.tsx`, with `useSwitches`                                                                                                                 | a checkbox with its own pending and error state                     |
| Show label and value pairs                                                  | `src/theme/Facts.tsx`                                                                                                                                      | a local `<dl>` grid                                                 |
| Choose visual tokens and shared interaction styles                          | `src/theme/tokens.css` and [design system](design-system.md)                                                                                               | per-page palettes, font sizes, radii or elevation                   |
| Decide whether Environment lists an entity by its room                      | `hasRoom` and `useHasRoom` in `src/pages/environment/rooms.ts`                                                                                             | an area check in a view                                             |
| Choose floor-plan label display density                                     | `src/pages/environment/markers/display.ts` and `src/theme/tokens.css`                                                                                      | per-marker font overrides or stored layout sizes                    |
| Observe the panel theme for imperative rendering                            | `src/theme/mode.ts`                                                                                                                                        | reading HA or watching DOM classes in widgets                       |

## Guards

Guarded now:

- `tests/guards.test.ts` keeps the HA client library, `hass`, HA page paths,
  message subscriptions and state interpretation inside `src/ha/`, except for the
  element HA mounts in `src/main.tsx`; the layer's inner modules are private to it.

- `tests/backend/test_guards.py` keeps `hass` and HA imports inside
  `integration/ha_panel/ha/`, except for the entry point `__init__.py`, and lets the layer import only the panel's terms.
  `tests/backend/test_home_boundary.py` runs the executor with an invented home
  and no HA module.
- `tests/view-state.test.ts` checks what going back restores and that another page's history entry is left
  alone; `tests/guards.test.ts` confines the history entry to `src/core/view-state.ts` and rejects browser storage.
- `tests/guards.test.ts` lets only `useShared` and the hooks of `src/ha/` follow state outside React.
- `tests/entity-controls.test.ts` checks when an entity is on, the messages for switches, that device settings are
  offered to administrators only, and which kept dialog may open again.
- `tests/backend/test_controls.py` checks that only a user whom Home Assistant lets control an entity is
  offered its switch and can use it, and that a message is for administrators unless it says otherwise.
- `tests/backend/test_api.py` drives the panel API without Home Assistant and checks that a
  repeated save or conflict resolution gives the same answer.
- `tests/guards.test.ts` confines panel API paths and messages to
  `src/backend/api.ts`, keeps Home Assistant out of `src/backend/`, and checks that the frontend and backend name the same messages.

- Function length: Biome rule `noExcessiveLinesPerFunction` with
  `maxLines: 60` in `biome.json`, which leaves out JSX lines;
  `tests/guards.test.ts` counts them too. Never raise the limit; a flat table gets a
  per-file override there.

- `tests/guards.test.ts` checks unique subpage IDs, reserves
  `ha-` element names, allows `customElements.define` only in
  `defineElement`, and enforces the layer import boundaries (pages, widgets,
  binding, core, data). Page internals are private to their own subpage.
  It also prevents widgets and bindings from using the `hass` object or store
  hooks, disallows `document.body`, and checks that HA CSS variables and
  raw colors do not appear outside `src/theme/`.
- `tests/guards.test.ts` lets only `src/theme/SaveActions.tsx` use the save and
  discard icons, so editing pages share one Save and Discard pair.
- `tests/guards.test.ts` lets a component into `src/theme/` only when a second page or layer uses it.
- `tests/guards.test.ts` lets only `src/theme/FileButton.tsx` hold a file input.
- `tests/guards.test.ts` enforces the design-system palette and typography,
  radius and elevation utilities. `tests/theme.test.ts` checks text contrast
  between theme color roles and complete matching light/dark palettes, including chart-series contrast,
  the readability of alert signs and that no two chart lines look the same.
- `tests/theme.test.ts` checks that all floor-plan label size choices have
  complete shared theme presets.
- `tests/guards.test.ts` centralizes HA theme selection and requires Canvas
  components to observe the shared theme mode.
- Tests are type checked: `tsconfig.json` includes `tests/`.

- `tests/guards.test.ts` isolates the HomeDash adapter from the layout model and UI.
- `tests/guards.test.ts` keeps the raw HA store and connection inside the
  compatibility layer, and excludes preview code and fixtures from production.
- `tests/guards.test.ts` confines HA metadata and state interpretation to
  the compatibility layer, rejects literal entity identifiers in production and
  keeps service calls out of the browser.
- `tests/binding.test.ts`, `tests/markers.test.ts` and `tests/history.test.ts`
  cover unknown domains and classes, runtime enum and binary semantics,
  mixed history values, comparison axes, preserved gaps, categorical timelines
  and malformed stream data.
- `tests/entities.test.ts` and `tests/layout-editor.test.ts` check that
  unrecognized entity types are discovered and can be placed while present.
- `tests/registries.test.ts` covers registry decoding, membership resolution,
  updates, reconnect and shared subscription cleanup. `tests/list-grouping.test.ts`
  covers the grouping registry, unknown types, search, multi-tag membership,
  ungrouped ordering, Room entities outside the authored floor plan, entities without a room and
  runtime room history grouping by type and unit.
- `tests/entity-manager.test.ts` covers dynamic inventory, stable references across renames,
  independent rules, policy validation, failure decoding, the shown and the exact state and admin navigation.
  `tests/backend/test_store.py` verifies conditional saves and path checks for entity policy,
  first layout saves with their image, pruning of unreferenced images and section export.
- `tests/guards.test.ts` checks that every standalone page is mounted by the
  integration and the preview.
- `tests/devices-and-entities.test.ts` covers the tree of devices and entities, search and label filters, groups by
  label, device declarations, the area an entity has with a draft over it, the saved columns, what a save leaves
  of a draft or a choice, and an answer of the backend that could not be read.
- `tests/backend/test_views.py` checks that chosen columns are kept and neither exported nor compared nor replaced.
- `tests/automations.test.ts` covers automation discovery, status, last run, descriptions, links
  to HA's pages, visibility and administrator-only access.
- `tests/system-health.test.ts` covers what counts as needing attention, repair
  texts, discovery, updates, backup status, links to HA's pages, live changes and
  reconnects, and administrator-only access.
- `tests/app-devices.test.ts` covers navigation order, runtime readings,
  missing data and update timestamps. `tests/registries.test.ts` checks
  integration-based discovery including registrations without enabled entities.
- `tests/preview.test.ts` checks the finite panel host contract, projection
  identities, preview routing, example fixture references and the invented n8n replies.
- The layout is homedash-glance's `homedash.layout` contract:
  `tests/layout-contract.test.ts` runs its valid and invalid samples and its
  placement vectors from `contracts/homedash/`, a copy of the owner's files
  that is never edited here.

- `tests/backend/test_guards.py` also confines the logging library to the entry point and
  file changes to `store.py`, keeps feature names out of the store, keeps `merge.py`, `retry.py`, `serving.py` and
  `wanted.py` from importing anything of the panel, and rejects absolute host
  paths, processes, functions over 60 lines and function bodies written twice.
- `tests/backend/test_rules.py` checks that every file the rules and this document name
  exists, that the functions the table names are in their files, that every guard is listed here, that repository text is English, and that shell
  scripts write through `scripts/output.sh`.
  It also checks that the checks run on the project's own tools in `.mise/` and that
  scripts and workflows reach them through `bin/npm`.
- `tests/guards.test.ts` rejects mutable state at module level and checks that error texts, entity
  IDs, date formats and error boundaries stay with their owners. `tests/error-boundary.test.ts`
  covers how a failure is shown and retried.
- `tests/backend/test_api.py` checks that only `environment` and `entities` are public.
- `tests/backend/test_contract.py` validates invented contracts of every section with no Home
  Assistant module: the owner, required and unknown sections, assets, entry IDs and secrets.
  It keeps `contracts/example` valid and complete.
- `tests/backend/test_accounts.py`, `tests/backend/test_registry_policy.py`,
  `tests/backend/test_entity_policy.py`, `tests/backend/test_devices.py`,
  `tests/backend/test_integrations.py`, `tests/backend/test_native_yaml.py` and `tests/backend/test_http_policy.py` drive a contract through merge, record and executor to an
  invented home: edits survive, only changed fields and removals apply, conflicts are preserved,
  failures stay pending. The first also interrupts the creation of an account at each step.
- `tests/backend/test_registry_policy.py` checks that an export has every label and each device with one, but no label
  that waits to be removed; `tests/backend/test_entity_policy.py` checks the labels of an entity nobody declared.
- `tests/backend/test_merge.py` checks each rule of the merge, and on random histories of a contract and a home that an
  import changes only what the home changed, that both agree afterwards and that nothing is lost unasked.
- `tests/backend/test_import_export.py` merges invented exports with neither HA nor a YAML module, and runs the command from
  the package without its entry point. `tests/backend/test_registry_policy.py` takes one from a home and deploys the result.
- `tests/backend/test_guards.py` fixes the handoff functions, keeps startup modules out of runtime
  ones, and keeps watching and retrying out of change-driven sections.
- `tests/backend/test_pause.py` checks which starts are paused, that a pause tries and watches nothing
  and keeps what is pending, and that accepting the release ends it. `tests/backend/test_release.py` checks the
  warnings, their fix, and that issues wait until HA has started.
- `tests/backend/test_log_fields.py` checks that a record shows its fields.
- `tests/backend/test_onboard.py` completes an invented new home: each interruption, a time limit,
  the wizard working beside it, and failures that name the step and never the account.
  `tests/backend/test_guards.py` keeps the steps and requests in `integration/ha_panel/ha/onboarding.py`.
- `tests/registries.test.ts`, `tests/backend/test_entity_policy.py`: a unique ID that starts with a secret
  is named by its device in the panel, its document and its export.
- `tests/backend/test_installed.py` checks that the record appears with the owner, at the path the
  contract names, and is never replaced.
- `tests/guards.test.ts` rejects a function body or a record shape written twice in `src/`.
- `tests/guards.test.ts` confines `console` to `src/app/console-logger.ts`, rejects a
  `catch` handler that ignores its error, and keeps interface text out of components.

Deliberate duplication, not to be merged:

- `Area` and `Label` in `integration/ha_panel/wanted.py`: the type is the kind, and each
  follows its own registry.
- Section rules in the backend and in `src/data/entity-policy.ts`: the backend decides; the
  frontend check only helps the user before a save.

Rules no test can see, kept by review:

- Whether a logged field or an error text carries a secret: a statement about values.
- One reason to change per module: a judgement about concerns.
- Hiding is not access control: a statement about wording, not code shape.
- Subscribe and unsubscribe in pairs: cleanup pairing is not visible to a
  source scan.
- No deployment data in the repository: invented data is not detectable by
  pattern.
- Runtime capability assumptions: semantic completeness cannot be established
  by a source scan.
- Visual hierarchy, spacing composition and interaction suitability: browser
  review evaluates the rendered design against the design system.
- The floor plan's CSS places markers as `markerAt` does (the image shown
  whole at the layout's declared aspect, markers centred on their point):
  the vectors test `markerAt`, not the rendered CSS.
