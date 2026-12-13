import { html } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { type EntityRow, type Filter, filters, search } from "./entities";

export function renderEditor(
  rows: EntityRow[],
  query: string,
  filter: Filter,
  selected: string | undefined,
  actions: {
    query: (event: Event) => void;
    filter: (filter: Filter) => void;
    select: (id: string) => void;
    drag: (event: DragEvent, id: string) => void;
    remove: (id: string) => void;
  },
) {
  const visible = search(rows, query, filter);
  return html`
    <aside aria-label="Entities">
      <input type="search" aria-label="Search entities" placeholder="Search entities"
        .value=${query} @input=${actions.query}>
      <div class="filters" aria-label="Filter entities">
        ${Object.entries(filters).map(([id, { label }]) => {
          const key = id as Filter;
          const count = key === filter ? visible.length : search(rows, query, key).length;
          return html`<button type="button" aria-pressed=${key === filter}
            @click=${() => actions.filter(key)}>${label} (${count})</button>`;
        })}
      </div>
      <ul class="entities">
        ${repeat(
          visible,
          (row) => row.id,
          (row) => html`
          <li>
            <button class="entity" type="button" draggable=${!row.missing} ?disabled=${row.missing}
              aria-pressed=${selected === row.id}
              @click=${() => actions.select(row.id)}
              @dragstart=${(event: DragEvent) => actions.drag(event, row.id)}>
              <strong>${row.name}</strong>
              <small>${row.id}</small>
              <span>${row.missing ? "Missing" : row.state}</span>
              ${row.placed ? html`<small class="badge">Placed</small>` : ""}
            </button>
            ${
              row.placed
                ? html`<button type="button" aria-label=${`Remove ${row.name}`}
              @click=${() => actions.remove(row.id)}>Remove</button>`
                : ""
            }
          </li>
        `,
        )}
      </ul>
    </aside>
  `;
}
