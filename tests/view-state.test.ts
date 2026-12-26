import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { restoreScroll } from "../src/core/kept-scroll";
import { oneOf } from "../src/core/record";
import { createViewState } from "../src/core/view-state";

/** An invented browser tab: entries with their path and state. */
function tab(pathname: string, state: unknown = null) {
  const page = {
    location: { pathname },
    history: {
      state,
      replaceState: vi.fn((next: unknown) => {
        page.history.state = next;
      }),
    },
  };
  return page;
}
const open = (page: ReturnType<typeof tab>) =>
  createViewState(page as unknown as Pick<Window, "history" | "location">);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("gives a new panel what the last one left in the entry", () => {
  const page = tab("/example/environment", { root: true });
  const view = open(page);
  view.arrive("/example");
  view.write("environment/view", "room");
  view.flush();
  // Home Assistant's own part of the entry stays.
  expect(page.history.state).toMatchObject({ root: true });
  expect(open(page).read("environment/view")).toBe("room");
});

it("starts afresh in a new entry and ignores one it cannot read", () => {
  for (const state of [null, "text", { haPanel: "text" }])
    expect(open(tab("/example", state)).read("environment/view")).toBeUndefined();
});

it("marks each entry of the panel that the user moves to", () => {
  const page = tab("/example");
  const view = open(page);
  view.arrive("/example");
  view.write("environment/view", "list");
  view.flush();
  page.location.pathname = "/example/environment";
  page.history.state = null;
  view.arrive("/example");
  expect(open(page).read("environment/view")).toBe("list");
});

it("writes many changes at once and never into another page's entry", () => {
  const page = tab("/example");
  const view = open(page);
  view.arrive("/example");
  page.history.replaceState.mockClear();
  for (let top = 1; top <= 100; top++) view.write("list/scroll", { left: 0, top });
  vi.runAllTimers();
  expect(page.history.replaceState).toHaveBeenCalledTimes(1);
  view.write("list/scroll", { left: 0, top: 0 });
  page.location.pathname = "/example-other";
  vi.runAllTimers();
  expect(page.history.replaceState).toHaveBeenCalledTimes(1);
});

it("accepts only a choice that still exists", () => {
  const isView = oneOf(["room", "list"]);
  expect(["room", "gone", undefined, 1].map(isView)).toEqual([true, false, false, false]);
});

it("scrolls back once the content is large enough, unless the user scrolls first", () => {
  let changed = () => {};
  vi.stubGlobal(
    "MutationObserver",
    class {
      constructor(attempt: () => void) {
        changed = attempt;
      }
      observe() {}
      disconnect() {
        changed = () => {};
      }
    },
  );
  const area = (largest: number) => {
    const element = Object.assign(new EventTarget(), {
      largest,
      scrollLeft: 0,
      scrollTop: 0,
      scrollTo: ({ top }: { top: number }) => {
        element.scrollTop = Math.min(top, element.largest);
      },
    });
    return {
      element,
      restore: restoreScroll(element as unknown as HTMLElement, { left: 0, top: 90 }),
    };
  };
  const loading = area(10);
  expect(loading.restore.active()).toBe(true);
  loading.element.largest = 200;
  changed();
  expect([loading.element.scrollTop, loading.restore.active()]).toEqual([90, false]);

  const touched = area(10);
  touched.element.dispatchEvent(new Event("wheel"));
  touched.element.largest = 200;
  changed();
  expect([touched.element.scrollTop, touched.restore.active()]).toEqual([10, false]);
  vi.unstubAllGlobals();
});
