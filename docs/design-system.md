# HA Panel design system

HA Panel is an operational interface for observing and managing a home.
Every page, component and interaction state follows this document. A feature
introduces its content and behavior through the existing visual system.

## Design direction

Use a quiet, precise interface with clear information density, measured spacing
and strong alignment. The floor plan and live readings are the primary visual
content. Grouped records use continuous tables rather than disconnected cards.
Controls and navigation are compact and visually consistent. Reserve elevation
for floating overlays and map markers that require separation from the image.
Use color and icons to communicate selection, actions and meaningful states.

A visual change starts with an existing pattern. If a new reusable pattern is
necessary, update the design system and its implementation together. Apply the
change to every existing use of that pattern. Review desktop and narrow layouts
against the same system before considering the feature complete.

## Tokens

`src/theme/tokens.css` is the only owner of production visual tokens. CSS
custom properties declare the approved values, Tailwind aliases expose them
to components and shared classes implement interaction states. The palette is
warm neutral, graphite and deep teal in light mode, and deep graphite,
warm gray and muted light teal in dark mode. All colors are semantic roles:

| Role        | Token                 | Use                                                  |
| ----------- | --------------------- | ---------------------------------------------------- |
| Background  | `--panel-background`  | Page background and subtle grouped rows              |
| Surface     | `--panel-surface`     | Tables, inputs, controls and dialogs                 |
| Text        | `--panel-text`        | Primary information                                  |
| Muted       | `--panel-muted`       | Supporting information and identifiers               |
| Divider     | `--panel-divider`     | Fine borders and separators                          |
| Accent      | `--panel-accent`      | Selection, focus, primary actions and data series    |
| Accent soft | `--panel-accent-soft` | Hover, selected background and secondary data series |
| Canvas      | `--panel-canvas`      | Neutral floor-plan surround                          |
| Backdrop    | `--panel-backdrop`    | Modal backdrop                                       |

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

| Pattern             | Shared implementation                                                             | Usage                                                  |
| ------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Shell and main tabs | `.panel-shell`, `.panel-navigation`, `.panel-tab`                                 | Consistent page width, spacing and selected navigation |
| Controls            | `.panel-control`                                                                  | Buttons, select controls and their interaction states  |
| Column sorting      | `SortButton` (`src/theme/SortButton.tsx`), `sortBy` (`src/theme/sort.ts`)         | Every table header; click sorts, click again reverses  |
| Save and discard    | `SaveActions` (`src/theme/SaveActions.tsx`)                                       | The first controls of every editing page's action row  |
| Local tabs          | `.environment-tabs`                                                               | Related view and range controls                        |
| Search              | `.entity-search` or `.reading-list__search`                                       | Consistent labeling, input border and focus            |
| Surfaces            | `.panel-card`, `.reading-list__table`                                             | Continuous information areas with restrained borders   |
| Data rows           | `.entity-row`, `.reading-list__row`                                               | Aligned content, consistent hover and focus            |
| Data table          | `.reading-list__columns`, `.reading-list__header`, `.reading-list__group-heading` | Compact grouped records and consistent columns         |
| Floor plan          | `.floor-plan-canvas`, `.marker`, `.marker-group`                                  | Legible map overlays with stable coordinate placement  |
| Floating detail     | `.history-preview`, `.history-dialog`                                             | Shared panel borders, radius and elevation             |

Every table sorts by any data column from its header: `SortButton` shows the
column's label and direction, and `sortBy` orders rows with one comparison
(numbers numerically, text naturally, empty values last in either direction). Grouped tables keep
groups together and sort inside each group. Columns that hold controls, such
as checkboxes, are not sortable.

Every page that edits saved configuration starts its action row with
`SaveActions`: Save is the primary button and marks unsaved changes; Discard
returns the draft to the saved version. Pages never draw their own save or
discard buttons.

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
