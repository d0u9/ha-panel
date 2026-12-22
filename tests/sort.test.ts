import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { SortButton } from "../src/theme/SortButton";
import { nextSort, sortBy } from "../src/theme/sort";

it("sorts numbers numerically, text naturally and empty values last", () => {
  const rows = ["item 10", 3, undefined, "item 2", 12];
  expect(sortBy(rows, { key: "v", direction: "ascending" }, (row) => row)).toEqual([
    3,
    12,
    "item 2",
    "item 10",
    undefined,
  ]);
});

it("keeps empty values last when descending", () => {
  expect(sortBy([3, undefined, 12], { key: "v", direction: "descending" }, (row) => row)).toEqual([
    12,
    3,
    undefined,
  ]);
});

it("reverses the sorted column and starts another one ascending", () => {
  const sorted = { key: "name", direction: "ascending" } as const;
  expect(nextSort(sorted, "name").direction).toBe("descending");
  expect(nextSort(nextSort(sorted, "name"), "name").direction).toBe("ascending");
  expect(nextSort(sorted, "area")).toEqual({ key: "area", direction: "ascending" });
});

it("says the direction in the button only where asked and sorted", () => {
  const render = (column: string, announce?: boolean) =>
    renderToStaticMarkup(
      createElement(SortButton<string>, {
        label: "Name",
        column,
        sort: { key: "name", direction: "ascending" },
        onSort: () => {},
        announce,
      }),
    );
  expect(render("name", true)).toContain("sorted ascending");
  expect(render("id", true)).not.toContain("sorted");
  expect(render("name")).not.toContain("sorted");
});
