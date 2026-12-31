// @vitest-environment happy-dom
import { renderWithTheme } from "@guia-la/testing/render";
import { act, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { PlacesMap } from "./map";

/**
 * Failure class served: on a weak signal the map's own code doesn't arrive,
 * and the screen goes blank with it, blames the phone, or never tries again.
 */
const signal = vi.hoisted(() => ({ code: "none" as "none" | "slow" | "here" }));
vi.mock("./load-map", () => ({
  loadMap: () =>
    signal.code === "slow"
      ? new Promise(() => {})
      : signal.code === "here"
        ? Promise.resolve(
            ({ move }: { move?: number }) => `the street map, ${move} moves`,
          )
        : Promise.reject(new Error("the signal dropped")),
}));

const open = (drawing?: ReactNode, locate?: () => Promise<boolean>) =>
  renderWithTheme(
    <PlacesMap
      center={{ lat: -1.25, lng: -48.55 }}
      zoom={12}
      bounds={{ west: -48.6, south: -1.3, east: -48.5, north: -1.2 }}
      places={[
        {
          slug: "praia-do-farol",
          name: "Praia do Farol",
          location: { lat: -1.23, lng: -48.55 },
        },
      ]}
      t={(key) => key}
      onOpenPlace={vi.fn()}
      drawing={drawing}
      whereIAm={
        locate && {
          canLocate: true,
          status: "idle",
          position: { lat: -1.25, lng: -48.55 },
          locate,
        }
      }
    />,
  );

afterEach(() => {
  vi.useRealTimers();
});

it.each([
  ["the drawing", <p key="d">the drawn island</p>, "mapDrawn"],
  ["the list alone", undefined, "mapNotLoaded"],
])(
  "shows %s while the map's code can't come, and tries again",
  async (_, drawing, words) => {
    signal.code = "none";
    const { container, unmount } = open(drawing);
    await act(async () => {});
    expect(container.textContent).toContain("Praia do Farol");
    expect(container.textContent).toContain(`widgets.places.${words}`);
    // It is the signal, not the phone.
    expect(container.textContent).not.toContain("mapUnavailable");

    signal.code = "here";
    act(() =>
      container
        .querySelector<HTMLElement>('[aria-label="widgets.places.mapRetry"]')!
        .click(),
    );
    await act(async () => {});
    expect(container.textContent).toContain("the street map");
    expect(container.textContent).not.toContain(words);
    unmount();
  },
);

it("stops waiting for code that never comes", async () => {
  vi.useFakeTimers();
  signal.code = "slow";
  const { container, unmount } = open(<p>the drawn island</p>);
  await act(async () => {});
  expect(container.textContent).not.toContain("the drawn island");
  act(() => vi.advanceTimersByTime(8_000));
  expect(container.textContent).toContain("the drawn island");
  unmount();
});

it("moves for a press that was answered before any map came", async () => {
  vi.useFakeTimers();
  signal.code = "slow";
  const tap = (name: string) =>
    act(async () =>
      container
        .querySelector<HTMLElement>(`[aria-label="widgets.places.${name}"]`)!
        .click(),
    );
  const { container, unmount } = open(<p>the drawn island</p>, () =>
    Promise.resolve(true),
  );
  await tap("whereIAm");
  // There is no mark to speak of yet.
  expect(container.textContent).not.toContain("whereIAmFound");
  act(() => vi.advanceTimersByTime(8_000));
  expect(container.textContent).toContain("the drawn island");
  signal.code = "here";
  await tap("mapRetry");
  expect(container.textContent).toContain("the street map, 1 moves");
  unmount();
});
