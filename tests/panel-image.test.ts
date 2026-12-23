import { afterEach, expect, it, vi } from "vitest";
import { usePanelImage } from "../src/backend/panel-data";

const hooks = vi.hoisted(() => ({
  logger: { warning: vi.fn() },
  effect: vi.fn(),
  memo: vi.fn(),
  state: vi.fn(),
  channel: vi.fn(),
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: hooks.effect,
  useMemo: hooks.memo,
  useState: hooks.state,
}));
vi.mock("../src/core/log", () => ({ useLogger: () => hooks.logger }));
vi.mock("../src/ha/channel", () => ({ useChannel: hooks.channel }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("refetches the same authenticated image on each successful layout refresh", async () => {
  vi.stubGlobal("location", { origin: "https://example.test" });
  const fetchWithAuth = vi
    .fn()
    .mockResolvedValueOnce(new Response("first"))
    .mockResolvedValueOnce(new Response("second"));
  hooks.channel.mockReturnValue({ request: fetchWithAuth });
  let memo: unknown;
  hooks.memo.mockImplementation((create: () => unknown) => (memo ??= create()));
  let result: unknown;
  hooks.state.mockImplementation(() => [
    result,
    (value: unknown) => {
      result = value;
    },
  ]);
  let previous: readonly unknown[] = [];
  let cleanup: (() => void) | undefined;
  hooks.effect.mockImplementation((effect: () => () => void, dependencies: readonly unknown[]) => {
    if (
      dependencies.length === previous.length &&
      dependencies.every((value, index) => Object.is(value, previous[index]))
    )
      return;
    previous = dependencies;
    cleanup?.();
    cleanup = effect();
  });
  const create = vi
    .spyOn(URL, "createObjectURL")
    .mockReturnValueOnce("blob:https://example.test/first")
    .mockReturnValueOnce("blob:https://example.test/second");
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const url = new URL("/api/ha_panel/environment/floorplan.svg", location.origin);
  const first = {};
  const second = {};

  try {
    expect(usePanelImage(url, first)).toBeUndefined();
    await vi.waitFor(() =>
      expect(usePanelImage(url, first)?.url?.href).toBe("blob:https://example.test/first"),
    );
    expect(fetchWithAuth).toHaveBeenCalledOnce();

    expect(usePanelImage(url, second)).toBeUndefined();
    await vi.waitFor(() =>
      expect(usePanelImage(url, second)?.url?.href).toBe("blob:https://example.test/second"),
    );
    expect(fetchWithAuth.mock.calls).toEqual([
      [url.pathname, { cache: "no-cache" }],
      [url.pathname, { cache: "no-cache" }],
    ]);
    expect(await (create.mock.calls[0][0] as Blob).text()).toBe("first");
    expect(await (create.mock.calls[1][0] as Blob).text()).toBe("second");
    expect(revoke).toHaveBeenCalledWith("blob:https://example.test/first");
  } finally {
    cleanup?.();
  }
});
