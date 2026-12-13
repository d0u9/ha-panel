import { createElement, type PointerEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { usePlanNavigation } from "../src/pages/environment/usePlanNavigation";

function createPan() {
  const viewport = {
    dataset: { zoomed: "true" },
    scrollLeft: 12,
    scrollTop: 15,
    setPointerCapture: vi.fn(),
    scrollTo: vi.fn(),
  };

  let navigation: ReturnType<typeof usePlanNavigation> | undefined;
  function Harness() {
    // Render with React so the real hook initializes its gesture refs.
    navigation = usePlanNavigation();
    return null;
  }
  renderToStaticMarkup(createElement(Harness));
  if (!navigation) throw new Error("Plan navigation did not mount.");
  const pointer = (x: number, y: number) =>
    ({
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons: 1,
      clientX: x,
      clientY: y,
      currentTarget: viewport,
      target: { closest: () => null },
    }) as unknown as PointerEvent<HTMLElement>;
  return { navigation, viewport, pointer };
}

it("suppresses the click after a pan even if pointer capture has ended", () => {
  const { navigation, viewport, pointer } = createPan();
  navigation.startPan(pointer(0, 0));
  navigation.movePan(pointer(0, 8));
  navigation.endPan(pointer(0, 8));
  expect(viewport.setPointerCapture).toHaveBeenCalledOnce();
  expect(viewport.scrollTo).toHaveBeenCalledWith(12, 7);
  expect(navigation.consumePanClick()).toBe(true);
  expect(navigation.consumePanClick()).toBe(false);
});

it("preserves normal clicks and clears stale suppression when a new press begins", () => {
  const { navigation, viewport, pointer } = createPan();
  navigation.startPan(pointer(0, 0));
  navigation.movePan(pointer(2, 1));
  navigation.endPan(pointer(2, 1));
  expect(viewport.scrollTo).not.toHaveBeenCalled();
  expect(navigation.consumePanClick()).toBe(false);

  navigation.startPan(pointer(0, 0));
  navigation.movePan(pointer(0, 8));
  navigation.endPan(pointer(0, 8));
  navigation.startPan(pointer(0, 8));
  expect(navigation.consumePanClick()).toBe(false);
});
