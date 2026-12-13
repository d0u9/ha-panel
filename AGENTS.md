# AGENTS.md

ha-panel builds My Home, a custom Home Assistant sidebar panel
(`panel_custom`). Read the
[project requirements](docs/project.md) before changing behaviour. They
describe the target design, not finished functionality, and their
[fact ownership table](docs/project.md#fact-ownership) says which system owns
each fact.

The global rules apply here. This file adds only what is specific to this
repository.

## Data in the repository — mandatory

The repository holds code only. Deployment facts (users, rooms, entity IDs,
the user-to-subpage table) belong to the configuration repository.

- `my-home.js` is served from `/local/` without login. It never contains
  deployment data.
- Use invented data in tests, examples and docs: users `alice`, `bob`;
  entities such as `sensor.example_temperature`; areas such as `area-a`.
- Never copy real entity IDs, user names, user IDs or HA URLs from a running
  instance.

## Panel model — mandatory

- **The panel writes no data.** All panel data is authored in the
  configuration repository and read from the data folder `panel.config`
  names. Editors produce files to export; they never save into Home
  Assistant.
- **Subpages go behind one interface.** Each subpage implements the subpage
  interface in its own file and is listed once in the subpage registry.
  Navigation, routing and page visibility iterate the registry. Only the
  registry imports a subpage module.
- **Administrator-only standalone pages use HA’s boundary.** They mount
  only through a `panel_custom` entry with `require_admin: true`. The shell
  uses `hass.user.is_admin` for UI visibility and `hass.panels` for registered
  destinations. `tests/navigation.test.ts` checks both conditions.
- **Users are matched by ID.** The panel compares `hass.user.id` with the
  IDs in `panel.config`. It never matches by user name.
- **Mutable state lives in the element instance.** Module-level values are
  constants only, such as the registry.
- **One subscription per data stream.** Every HA subscription is a
  collection from `getCollection` (`home-assistant-js-websocket`), defined
  once in the module that owns that data. Its key starts with `_haPanel/`
  and includes any parameters, such as
  `_haPanel/history/sensor.example_temperature`. The collection counts
  subscribers, opens the stream for the first, closes it 5 seconds after the
  last leaves, replays the current value to late subscribers and refetches
  after a reconnect. Only collection modules call `subscribeMessage`.
- **Subscribe and unsubscribe in pairs.** React components return the
  unsubscribe function from `useEffect`, or pass the subscription to
  `useSyncExternalStore`.
- **Hiding is not access control.** Per-user filtering only shapes the
  interface. Never describe it, in code or docs, as a security boundary.

## Code structure — mandatory

Adapted from the HomeDash frontend design (Widget Host, Binding, View
registry).

- **Layers.** `src/core/` holds types and helpers every layer shares (the
  subpage interface, `defineElement`) and imports no other layer;
  `src/app/` holds the shell and router; `src/pages/<id>/` one
  subpage each; `src/widgets/` the widget registry, the widget host and the
  widgets; `src/binding/` turning HA state into widget input; `src/data/`
  collections and data folder loading; `src/theme/` shared styles. Pages
  never import each other. `src/widgets/` and `src/binding/` never import
  `src/data/` or a page. `src/data/` imports only `src/core/`.
- **Elements are defined through `defineElement`** (`src/core/elements.ts`),
  never `customElements.define` directly.
- **Hosts fetch, widgets render.** A widget receives its input and options
  as props and only renders them. It never reads `hass`, uses the HA store
  hooks, subscribes or fetches. The widget host resolves the binding, validates the input and
  renders the widget; a widget that throws or gets invalid input shows an
  error in its own place and leaves the page working.
- **One binding rule.** One function turns an entity's state into a binding
  result: a value, or an issue (`missing` when the entity does not exist,
  `invalid` for `unavailable`, `unknown` or a value that does not parse).
  Numbers parse strictly: JSON numbers as they are, strings only when they
  match a decimal pattern and are finite; never `Number()` or
  `parseFloat()`. Display precision uses `Intl.NumberFormat`. Widgets never
  test state strings themselves.
- **Pages declare their data.** A subpage declares which files of its data
  folder it needs; the shell loads them, validates them with the subpage's
  one validation function and passes the result in. A subpage never
  fetches its data itself.
- **Logic is pure functions.** Coordinate conversion, entity search and
  filtering, layout merging and export are pure functions with tests.
  Components call them and render. Values that can be computed are never
  stored.
- **Render on own change only.** Home Assistant passes a new `hass` on every
  state change. A component re-renders only when the state objects it
  depends on change; state objects are immutable, so comparing identity is
  enough.
- **Share on the second use.** A component moves to `src/widgets/` or
  `src/theme/` when a second page needs it, not before.
- **Own tokens only.** Colours, fonts and spacing come from `src/theme/`.
  Home Assistant supplies the dark-mode flag and no styling variables.
  Dark mode is wired (flag, `.dark` class, `dark:` variant) but has no
  token values yet, so the panel always looks light.
- **Portals stay in the shadow root.** Portal targets come from the
  `PortalContainer` context.

## Ownership

Look here before writing a helper, a loop or a type. A second caller of
something without a row adds the row and its owner in the same change.

| To do                                      | Use                                                | Do not write                                                   |
| ------------------------------------------ | -------------------------------------------------- | -------------------------------------------------------------- |
| Read or export the HomeDash layout         | `src/pages/environment/adapters/homedash.ts`       | protocol fields in components                                  |
| Query layout markers and members           | `src/pages/environment/layout/model.ts`            | scans in components                                            |
| Edit markers and membership                | `src/pages/environment/layout/operations.ts`       | building modified layouts in the UI                            |
| Convert floor plan coordinates             | `src/pages/environment/layout/geometry.ts`         | separate projection formulas                                   |
| Read entity states                         | `hass.states`                                      | a cached copy of states                                        |
| Read placed entities for Environment views | `src/pages/environment/usePlacedEntities.ts`       | resolving the same marker bindings separately in each view     |
| History, statistics, registries            | `hass.connection` websocket commands               | a second websocket, REST calls, a stored token                 |
| Subscribe to HA data                       | `getCollection` from `home-assistant-js-websocket` | reference counting, grace timers or reconnect handling by hand |
| Call a service                             | `hass.callService`                                 | a raw websocket `call_service` message                         |
| Observe frontend HA updates                | `src/data/hass-store.ts` and its hooks             | rerendering the React root for every HA update                 |
| Identify the current user                  | `hass.user`                                        | user lookups by name                                           |

## Changing code

- **Look before writing — mandatory.** Check the JavaScript standard library
  and React before this repository. In particular: `Array.prototype` methods,
  `Object.entries`/`fromEntries`, `structuredClone`, `URL` and
  `URLSearchParams`, `Intl` for number and date formatting.
- Formats change in place: the `panel.config` schema has no aliases or
  version shims. The configuration repository changes its table format when
  it moves to the panel version that needs it.
- A function stays within 60 lines, unless it is one flat table.
- Run `npm run check` (Biome lint and format check, Vitest, type check and
  build) before every commit. `npm run format` applies Biome's fixes. CI runs
  the same check on every push.

## Guards

Guarded now:

- `tests/guards.test.ts` permits HA message subscriptions only in `src/data/collections/`.

- Function length: Biome rule `noExcessiveLinesPerFunction` with
  `maxLines: 60` in `biome.json`. Never raise the limit; a flat table gets a
  per-file override there.

- `tests/guards.test.ts` checks unique subpage IDs, reserves
  `ha-` element names, allows `customElements.define` only in
  `defineElement`, and enforces the layer import boundaries (pages, widgets,
  binding, core, data). Page internals are private to their own subpage.
  It also prevents widgets and bindings from using the `hass` object or store
  hooks, disallows `document.body`, and checks that HA CSS variables and
  raw colors do not appear outside `src/theme/`.
- Tests are type checked: `tsconfig.json` includes `tests/`.

- `tests/guards.test.ts` isolates the HomeDash adapter from the layout model and UI.
- The layout is homedash-glance's `homedash.layout` contract:
  `tests/layout-contract.test.ts` runs its valid and invalid samples and its
  placement vectors from `contracts/homedash/`, a copy of the owner's files
  that is never edited here.

Each rule below gets its test with the first code it applies to; until then
it is kept by review.

| Rule                             | Planned guard | Why none yet             |
| -------------------------------- | ------------- | ------------------------ |
| Ownership table matches the code | table check   | only `hass` owners exist |

Rules no test can see, kept by review:

- Hiding is not access control: a statement about wording, not code shape.
- Subscribe and unsubscribe in pairs: cleanup pairing is not visible to a
  source scan.
- No deployment data in the repository: invented data is not detectable by
  pattern.
- The floor plan's CSS places markers as `markerAt` does (the image shown
  whole at the layout's declared aspect, markers centred on their point):
  the vectors test `markerAt`, not the rendered CSS.

## Known violations

A change that cannot keep a rule adds its line here.

None at present.
