# HA Panel design system

HA Panel is an operational interface for observing and managing a home.
Every page, component and interaction state follows this document. A feature
introduces its content and behavior through the existing visual system.

## Design direction

Use a quiet, precise interface with clear information density, measured spacing
and strong alignment. The floor plan and live readings are the primary visual
content. Grouped records use continuous tables rather than disconnected cards.
Controls and navigation are compact and visually consistent. Cards and
tables lie on the ground with a faint shadow; only floating overlays and map markers rise further.
Use color and icons to communicate selection, actions and meaningful states.

A visual change starts with an existing pattern. If a new reusable pattern is
necessary, update the design system and its implementation together. Apply the
change to every existing use of that pattern. Review desktop and narrow layouts
against the same system before considering the feature complete.

## Tokens

`src/theme/tokens.css` is the only owner of production visual tokens. CSS
custom properties declare the approved values, Tailwind aliases expose them
to components and shared classes implement interaction states. The palette is
white surfaces on a warm white ground with ink blue in light mode, and night blue
with a light blue in dark mode. Orange is only for what needs attention. All colors are semantic roles:

| Role        | Token                 | Use                                                  |
| ----------- | --------------------- | ---------------------------------------------------- |
| Background  | `--panel-background`  | Page background and subtle grouped rows              |
| Surface     | `--panel-surface`     | Tables, inputs, controls and dialogs                 |
| Text        | `--panel-text`        | Primary information                                  |
| Muted       | `--panel-muted`       | Supporting information and identifiers               |
| Divider     | `--panel-divider`     | Fine borders and separators                          |
| Accent      | `--panel-accent`      | Selection, focus, primary actions and data series    |
| Accent soft | `--panel-accent-soft` | Hover, selected background and secondary data series |
| Alert       | `--panel-alert`       | Solid ground of a sign that something needs the user |
| Alert ink   | `--panel-alert-ink`   | Text and symbols on that ground                      |
| Canvas      | `--panel-canvas`      | Neutral floor-plan surround                          |
| Backdrop    | `--panel-backdrop`    | Modal backdrop                                       |

Nothing depends on telling colors apart. The accent is blue and the alert orange, the pair that
stays distinct in the common color deficiencies, and each state also has its own shape or pattern:

- **Needs the user:** a sign, dark on solid orange, with a symbol, a word or a count. `role="alert"`
  brings its exclamation mark by itself, `.panel-card[data-alert]` turns the heading into a sign and
  `.alert-chip` marks a word or a symbol. No tinted boxes and no colored edges.
- **No value:** hatched, with a dashed edge and an unplugged symbol.
- **On and off:** a filled switch with its knob right and a bar, or a hollow one with its knob left
  and a ring.
- **Chart lines:** each has its own dashes (`seriesDash`), also in the legend.

Orange has no other use, chart series included, so that it stays noticed.
A label's own color, chosen in Home Assistant, is the one exception: it stands as a dot and a light tint
beside the label's name.

Use the accent sparingly to maintain visual hierarchy. Readable text and
identifiable symbols accompany state distinctions. A new semantic color has
one role and one token, with contrast checked in its actual foreground and
background combinations. Ordinary text must meet WCAG AA contrast.
Both palettes declare the same color and colored elevation roles. The panel
root observes HA’s dark-mode flag and applies the matching palette and native
color scheme. Components inherit their role values immediately, keeping
foreground and background contrast consistent during the change. Canvas
renderers observe the shared theme mode through `src/theme/mode.ts` and
redraw using the active tokens when it changes, even without new data. The
floor-plan image is authored data and retains its original colors.

Typography uses the shared system font for reading and controls, and a
monospace font for entity identifiers. The approved text scale is:

| Role                       | Utility        |
| -------------------------- | -------------- |
| Compact map detail         | `text-micro`   |
| Secondary dense identifier | `text-caption` |
| Secondary label            | `text-xs`      |
| Dense row or control       | `text-control` |
| Regular body               | `text-sm`      |
| Section heading            | `text-base`    |
| Dialog heading             | `text-xl`      |
| Page heading               | `text-2xl`     |

Charts read the same font tokens as text components. Numeric values use
tabular figures and a consistent formatting rule. Use the shared font weights
and line heights rather than defining a new text style in each component.

Spacing uses the four-pixel Tailwind spacing scale. Half steps are available
for compact controls and icon alignment. Surface geometry uses
`--panel-radius` and control geometry uses `--panel-radius-sm`, exposed as
`rounded-surface` and `rounded-control`. Elevation is a theme token. Keep
surface borders and dividers fine and consistent.

## Component patterns

| Pattern               | Shared implementation                                                                | Usage                                                                       |
| --------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Shell and main tabs   | `.panel-shell`, `.panel-navigation`, `.panel-tab`                                    | Consistent page width, spacing and selected navigation                      |
| Controls              | `.panel-control`                                                                     | Buttons, select controls and their interaction states                       |
| Text beside a control | `.panel-label`                                                                       | Field labels and counts in an action row                                    |
| Column sorting        | `SortButton` (`src/theme/SortButton.tsx`), `sortBy`, `useSort` (`src/theme/sort.ts`) | Every table header; click sorts, click again reverses                       |
| Save and discard      | `SaveActions` (`src/theme/SaveActions.tsx`)                                          | The first controls of every editing page's action row                       |
| Choosing a file       | `FileButton` (`src/theme/FileButton.tsx`)                                            | Every upload or import; never the browser's own field                       |
| On and off            | `Switch` (`src/theme/Switch.tsx`), `.panel-switch`                                   | A checkbox with the role `switch`; acts at once                             |
| Device settings       | `DeviceLinks` (`src/theme/DeviceLinks.tsx`)                                          | The button to Home Assistant's page of a device                             |
| Alert                 | `role="alert"`, `.alert-chip`, `.alert-count`, `.panel-card[data-alert]`             | Signs for what needs the user, as described above                           |
| Floating choices      | `.panel-popover`, `.panel-option`                                                    | A panel beside its button; a click elsewhere or Escape closes it            |
| Label                 | `LabelChip` (`src/pages/entity-manager/LabelChip.tsx`), `.label-chip`                | A label or a short state; two in a row's cell, then a count                 |
| Selection bar         | `.selection-bar`                                                                     | Actions for the selected rows, there only while there are any               |
| Wide editable table   | `.entity-table`, `.entity-detail`                                                    | Header and names stay in sight; one record's details stand beside the table |
| Label and value pairs | `Facts` (`src/theme/Facts.tsx`)                                                      | Read-only details in two aligned columns                                    |
| Local tabs            | `.environment-tabs`                                                                  | Related view and range controls                                             |
| Search                | `.entity-search` or `.reading-list__search`                                          | Consistent labeling, input border and focus                                 |
| Surfaces              | `.panel-card`, `.reading-list__table`                                                | Continuous information areas with restrained borders                        |
| Page body             | `PageScroll` (`src/theme/PageScroll.tsx`)                                            | The scrolling area of a page; keeps its position on back                    |
| Data rows             | `.entity-row`, `.reading-list__row`                                                  | Aligned content, consistent hover and focus                                 |
| Data table            | `.reading-list__columns`, `.reading-list__header`, `.reading-list__group-heading`    | Compact grouped records and consistent columns                              |
| Floor plan            | `.floor-plan-canvas`, `.marker`, `.marker-group`                                     | Legible map overlays with stable coordinate placement                       |
| Floating detail       | `.history-preview`, `.entity-dialog`                                                 | Shared panel borders, radius and elevation                                  |

Every table sorts by any data column from its header: `SortButton` shows the
column's label and direction, and `sortBy` orders rows with one comparison
(numbers numerically, text naturally, empty values last in either direction). Grouped tables keep
groups together and sort inside each group. Columns that hold controls, such
as checkboxes, are not sortable. Independent settings that wait for Save are checkboxes with their name in the header; a
switch acts at once.

Every page that edits saved configuration starts its action row with
`SaveActions`: Save is the primary button and marks unsaved changes; Discard
returns the draft to the saved version. Pages never draw their own save or
discard buttons.

A table row keeps its height while it is edited. A state that comes and goes shows
as a symbol in space reserved for it, with its text as the label; the text itself and the
actions that belong to one row are in the row's details. Only an error adds a line.

All interactive controls retain keyboard focus, selected and disabled states.
Select controls draw their focus outline inside the control border. Grouped
data rows use an indented, smaller body label beneath the group heading while
ungrouped rows align directly with the columns. Floor-plan label size options
select shared theme presets for typography, icon size and spacing.
Data tables align current readings and preserve identifiers when the layout
becomes narrow. Group headings belong to the continuous information surface;
they use the background token and a clear text hierarchy. History remains an
identifiable action on each reading. Map markers preserve their coordinate
contract. Every component uses the theme's visual roles even when its content
or data varies across installations.

Room History uses responsive room columns with the shared surface, divider,
typography and spacing roles. Series colors are theme roles that have
corresponding light and dark values. Compatible series share axes and a
legend; recorded-state timelines retain their own labels.

Layout rules such as grid columns, chart coordinates and responsive breakpoints
are presentation geometry. They belong to the corresponding component or theme
pattern. Color, typography, radius, spacing scale and elevation are shared
system decisions.

## Review and enforcement

The production source guard in `tests/guards.test.ts` enforces the theme
boundary for stylesheets, raw colors, local palette utilities, font sizes,
font families, arbitrary spacing, radii and elevation. `tests/theme.test.ts`
checks contrast and matching color roles in both palettes. Visual hierarchy, meaningful content, appropriate
information density and actual interaction quality require browser review.
Review both wide and narrow layouts, and verify keyboard focus and preservation
of existing interactions. The official local preview provides invented data
for this review. A design-system change includes the corresponding guard,
shared styles and existing affected components.
