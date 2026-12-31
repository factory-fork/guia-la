// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { BoatRouteData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";

import { useBoatRead } from "./use-boat-read";

vi.mock("expo-router", () => ({ useIsFocused: () => true }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "web" },
}));

/**
 * Without a connection the offline worker answers with the saved timetable,
 * and that one has no prices. The page can't tell it from a live answer
 * without prices, so it reads again when the connection returns.
 */

const ROUTE = {
  data_available: false,
  reason: "schedule_invalid",
} as unknown as BoatRouteData;

function Probe({ read }: { read: () => Promise<BoatRouteData> }) {
  return <output>{useBoatRead("route", read).state.status}</output>;
}

const flush = () => act(async () => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("reads again when the connection returns, and not once closed", async () => {
  const read = vi.fn(() => Promise.resolve(ROUTE));
  const view = renderWithTheme(<Probe read={read} />);
  await flush();
  expect(view.container.textContent).toBe("loaded");
  expect(read).toHaveBeenCalledTimes(1);

  act(() => void window.dispatchEvent(new Event("offline")));
  await flush();
  expect(read).toHaveBeenCalledTimes(1);

  act(() => void window.dispatchEvent(new Event("online")));
  // What was shown stays while the new answer is on its way.
  expect(view.container.textContent).toBe("loaded");
  await flush();
  expect(read).toHaveBeenCalledTimes(2);

  view.unmount();
  window.dispatchEvent(new Event("online"));
  await flush();
  expect(read).toHaveBeenCalledTimes(2);
});

it("keeps the answer read after the connection returned when the first read ends later", async () => {
  const answers: ((route: BoatRouteData) => void)[] = [];
  const read = vi.fn(
    () => new Promise<BoatRouteData>((resolve) => answers.push(resolve)),
  );
  function Reason() {
    const { state } = useBoatRead("route", read);
    return (
      <output>
        {state.status === "loaded" ? JSON.stringify(state.data) : state.status}
      </output>
    );
  }
  const view = renderWithTheme(<Reason />);
  await flush();
  act(() => void window.dispatchEvent(new Event("online")));
  await flush();
  expect(answers).toHaveLength(2);

  answers[1]!({ ...ROUTE, local_date: "live" } as BoatRouteData);
  await flush();
  expect(view.container.textContent).toContain("live");
  // The offline worker gives up on the first request and hands out its copy.
  answers[0]!({ ...ROUTE, local_date: "saved" } as BoatRouteData);
  await flush();
  expect(view.container.textContent).toContain("live");
  // Nor does the first read's own deadline turn the page into an error.
  await act(async () => vi.advanceTimersByTimeAsync(5_000));
  expect(view.container.textContent).toContain("live");
  view.unmount();
});
