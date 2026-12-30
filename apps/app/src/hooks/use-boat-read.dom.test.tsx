// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { BoatRouteData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";

import { useBoatRead } from "./use-boat-read";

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
