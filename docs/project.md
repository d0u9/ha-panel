# Project requirements

This document records decided requirements. It describes the target design,
not finished functionality.

## Purpose

A redesigned Home Assistant dashboard, built as a custom sidebar panel
(`panel_custom`) instead of generated Lovelace YAML. Pages are fully custom;
all data comes live from Home Assistant.

## Requirements

- **Inside Home Assistant only.** The panel is served and loaded by the HA
  frontend. A standalone web application is out of scope.
- **HA login.** Only logged-in HA users see the panel. The panel holds no
  token; it uses the session HA gives it. The panel code itself is served
  from `/local/` without login, so it carries no deployment data.
- **Live data.** States come from `hass.states` and update on push. History,
  statistics and the area, device and entity registries come from
  `hass.connection` websocket commands. Services are called with
  `hass.callService`. Nothing is copied into a static snapshot.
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
- At install, the configuration repository looks up each account's HA user
  ID (`config/auth/list`, admin only) and renders the table keyed by ID into
  `panel.config`. An account name with no HA user fails the install.
- The panel matches only `hass.user.id`. Display names can change and are
  never keys.
- Changing the table or recreating a user takes a new install.
- A role layer (user to role, role to subpages) is added only when several
  users share the same subpages.

## Structure

- One sidebar entry with its own navigation between subpages, such as an
  overview and a temperature page.
- Each subpage has its own URL under the panel path, taken from the `route`
  property HA passes, so it can be bookmarked and the back button works.
- A standalone subpage uses a second `panel_custom` entry pointing at the
  same code. The configuration repository marks the app entries with
  `config.my_home` and sets `config.my_home.entry` to the page ID on each
  standalone entry. The shell reads destinations from `hass.panels`.
- Settings has a standalone entry with `require_admin: true`. It is linked
  from My Home for administrators. Settings shows the version embedded by
  the build. Releases use the Git tag and development builds use the
  package version.
- `panel.config` holds one section per subpage, read only by that subpage.
  It says where the subpage's data is, never the data itself.

## Data

Code and data are separate. Changing data never needs a new build.

- Every piece of panel data is authored in the configuration repository and
  deployed by it into a data folder the panel reads, such as
  `/config/www/my-home-<random>/`, served as `/local/my-home-<random>/`.
- The panel writes nothing to Home Assistant. There is no runtime state that
  the configuration repository does not hold.
- Files under `/local/` are readable without logging in. The random part of
  the folder name keeps the URL from being guessed; it does not protect a
  leaked URL.

## Environment subpage

A floor plan with live entity markers.

- Data: the subpage's `panel.config` section gives the data folder URL, for
  example `environment: {data: /local/my-home-<random>/}`. The folder holds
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
  has another size, the page says so, and an administrator's Export saves
  the new size.
- A marker with several refs is one map location: it displays the first
  as the primary value above up to two more readings in order. A +N badge
  counts any remaining readings. Its preview shows every reading with its
  own 24-hour trend, and the detail charts share one time range and
  cursor. A marker placed by the editor gets an ID derived from its
  entity ID.
- Everyone sees the deployed layout. A marker's look depends on its entity
  (a value with unit, an on/off icon, home or away). Floor plan and List
  show a 24-hour history preview on hover. Clicking opens a panel dialog
  with 1-hour, 24-hour, 7-day and 30-day ranges. Home Assistant's recorder
  supplies the data through its history stream. The detail chart cursor
  shows the time and recorded state. Time without recorded data stays blank.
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
    Redo treat each marker drag as one change. A dot on Edit or Done marks
    changes without a confirmed copy. Download requests cannot confirm that
    the browser saved the file, so the warning remains until Copy succeeds
    or the draft matches the deployed layout. Reset restores that layout;
  - Export, which gives the complete `layout.json` to save into the
    configuration repository. A draft that is not exported is discarded by
    the next deploy or by Reset. Copy uses the same validated document.
- Markers whose entity no longer exists are hidden for viewers and flagged in
  edit mode.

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

Run `npm run check:contracts -- /path/to/homedash-glance` against the
intended checkout. Set `HOMEDASH_GLANCE_ROOT` to include this comparison
in `npm run check`. JSON comparison ignores formatting and object key order.
Other contract files must match byte for byte. Without a checkout, the
test suite uses the vendored samples and vectors.

When upgrading, refresh the copied contract directories from the owner,
record the source revision in [the contract notes](../contracts/homedash/README.md),
then run the checks. Keep format conversions inside the adapter. If a new
feature changes what a marker represents, extend the model and editor
explicitly before enabling that feature. The panel supports one contract
version at a time.

## Future direction

- Charts (history graphs) go behind one Chart component with a renderer
  registry, as in the HomeDash design: one series shape, chart libraries as
  renderers loaded with dynamic `import()`, indicators computed outside the
  chart as pure functions. Not built until a page needs a chart.
- If HomeDash's frontend also uses React, shared modules (binding, widget
  host, chart) may later move into a package both projects use.

## Fact ownership

| Fact                                            | Owner                     |
| ----------------------------------------------- | ------------------------- |
| Panel code, subpages, shared components         | this repository           |
| Released panel version (pinned, never `latest`) | configuration repository  |
| `panel_custom` registration                     | configuration repository  |
| User-to-subpage table, keyed by account name    | configuration repository  |
| Floor plan image and `layout.json`              | configuration repository  |
| The `homedash.layout` format                    | homedash-glance           |
| User IDs, states, history, registries           | Home Assistant at runtime |

## Delivery

- The build produces one file, `my-home.js`, defining the element
  `my-home-panel`, shown in the sidebar as My Home at `/my-home`. Element names never start with `ha-`: Home Assistant
  uses that prefix for its own elements (it already defines
  `ha-panel-home`). The build output is not committed.
- A release publishes `my-home.js` with its sha256. The configuration
  repository installs a pinned release into `/config/www/`, checks the
  sha256, and registers `module_url` with the version as a query, for
  example `/local/my-home.js?v=0.1.0`, so browsers drop the cached file.

## Tooling

- mise pins tool versions (`mise.toml`); the npm lockfile pins packages.
- Language and framework: TypeScript, React and Tailwind CSS.
- HA subscriptions: `home-assistant-js-websocket`, bundled into
  `my-home.js` because HA does not expose it to custom panels.
- Lint and format: Biome.
- Bundler: Vite. Tests: Vitest. Type check: TypeScript 7 (`tsc --noEmit`;
  Vite strips types when building).
- CI: GitHub Actions with `jdx/mise-action`. Every push runs `npm run
  check`; a `v*` tag also publishes a release with `my-home.js` and its
  sha256.

## Development

- `dev/ha/` is a throwaway Home Assistant for developing the panel: only
  virtual `example_*` entities, no `default_config`, so no discovery ever
  finds a real device. It is not the configuration repository's deployment.
- `dev/deploy.sh <ssh-host> [data-dir]` copies it to
  `/path/to/ha-panel-test` on that host, syncs the optional data folder
  (served as `/local/my-home-dev/`) and starts it on port 8124;
  `examples/data` holds invented data for it. The first
  visit creates the admin account.
- `npm run dev` starts the Vite dev server. The test HA loads `src/main.ts`
  from it (`module_url`, set by `deploy.sh` to this machine's address), so a
  browser refresh shows each change without building or deploying.
