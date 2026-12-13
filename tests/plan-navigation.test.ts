import type { LitElement } from "lit";
import { expect, it, vi } from "vitest";
import { PlanNavigation } from "../src/pages/environment/plan-navigation";

async function createPan() {
  const bounds = { left: 0, top: 0, width: 100, height: 100 };
  const viewport = {
    scrollLeft: 12,
    scrollTop: 15,
    getBoundingClientRect: () => bounds,
    setPointerCapture: vi.fn(),
    scrollBy: vi.fn(),
    scrollTo: vi.fn(),
  };
  const image = {
    closest: () => viewport,
    getBoundingClientRect: () => bounds,
    isConnected: true,
  } as unknown as HTMLImageElement;
  const host = {
    addController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
  } as unknown as LitElement;
  const navigation = new PlanNavigation(host, () => image);
  await navigation.zoomTo(2);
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
    }) as unknown as PointerEvent;
  return { navigation, viewport, pointer };
}

it("suppresses the click after a pan even if pointer capture has ended", async () => {
  const { navigation, viewport, pointer } = await createPan();
  navigation.startPan(pointer(0, 0));
  navigation.movePan(pointer(0, 8));
  navigation.endPan(pointer(0, 8));
  expect(viewport.setPointerCapture).toHaveBeenCalledOnce();
  expect(viewport.scrollTo).toHaveBeenCalledWith(12, 7);
  expect(navigation.consumePanClick()).toBe(true);
  expect(navigation.consumePanClick()).toBe(false);
});

it("preserves normal clicks and clears stale suppression when a new press begins", async () => {
  const { navigation, viewport, pointer } = await createPan();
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
