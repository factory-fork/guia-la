// @vitest-environment happy-dom
import type { MapViewProps } from "@guia-la/map";
import { renderWithTheme } from "@guia-la/testing/render";
import { act } from "react";
import { Linking } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlacesMap, type PlacesMapProps } from "./map";

/**
 * Failure class served: a map that hides a place, opens the wrong one, or
 * leaves a visitor with nothing when the browser cannot draw it.
 */
const view = vi.hoisted(() => ({ props: undefined as unknown }));
vi.mock("@guia-la/map/view", () => ({
  MapView: (props: unknown) => {
    view.props = props;
    return null;
  },
}));
// The red test names the props it wants before they exist (repo convention).
type VisitorProps = {
  visitor?: { lat: number; lng: number };
  visitorLabel?: string;
  move?: number;
};
const map = () => view.props as MapViewProps & VisitorProps;

type Where = {
  canLocate: boolean;
  status: "idle" | "locating" | "refused" | "unavailable";
  position?: { lat: number; lng: number };
  /** Resolves to whether this press found the visitor. */
  locate: () => Promise<boolean>;
};

const places = [
  {
    slug: "praia-do-farol",
    name: "Praia do Farol",
    category: "Beach",
    location: { lat: -1.23, lng: -48.55 },
  },
  {
    slug: "casa-do-cais",
    name: "Casa do Cais",
    location: { lat: -1.26, lng: -48.54 },
  },
];
const area = {
  center: { lat: -1.25, lng: -48.55 },
  zoom: 12,
  bounds: { west: -48.6, south: -1.3, east: -48.5, north: -1.2 },
};

let screen: ReturnType<typeof renderWithTheme>;
afterEach(() => {
  screen.unmount();
  view.props = undefined;
});

const page = (more: Partial<PlacesMapProps> & { whereIAm?: Where } = {}) => (
  <PlacesMap
    {...area}
    header={<h1>Places</h1>}
    places={places}
    t={(key) => key}
    onOpenPlace={vi.fn()}
    {...more}
  />
);

async function loaded() {
  // The map library loads on its own after the screen is open.
  for (let i = 0; i < 50 && !view.props; i += 1) {
    await act(() => new Promise((done) => setImmediate(done)));
  }
  expect(view.props).toBeDefined();
}

async function open(more: Partial<PlacesMapProps> & { whereIAm?: Where } = {}) {
  const onOpenPlace = vi.fn();
  screen = renderWithTheme(page({ ...more, onOpenPlace }));
  await loaded();
  return onOpenPlace;
}
const text = () => screen.container.textContent ?? "";
const press = (name: string) =>
  act(() =>
    screen.container
      .querySelector<HTMLElement>(`[aria-label="${name}"]`)!
      .click(),
  );

/** A press whose answer the test gives when it likes. */
function pressable() {
  const waiting: ((found: boolean) => void)[] = [];
  return {
    locate: vi.fn(
      () => new Promise<boolean>((resolve) => waiting.push(resolve)),
    ),
    answer: (found: boolean) =>
      act(async () => {
        waiting.shift()!(found);
        await Promise.resolve();
      }),
  };
}

const whereIAm = (more: Partial<Where> = {}): Where => ({
  canLocate: true,
  status: "idle",
  locate: vi.fn(() => Promise.resolve(false)),
  ...more,
});

describe("PlacesMap", () => {
  it("puts every place on the map, by name", async () => {
    await open();
    expect(map().markers).toEqual([
      {
        id: "praia-do-farol",
        label: "Praia do Farol",
        position: places[0]!.location,
      },
      {
        id: "casa-do-cais",
        label: "Casa do Cais",
        position: places[1]!.location,
      },
    ]);
    expect(map().bounds).toEqual(area.bounds);
  });

  it("shows the place of the chosen pin and opens it", async () => {
    const onOpenPlace = await open();
    expect(text()).not.toContain("Praia do Farol");
    act(() => map().onMarkerPress?.("praia-do-farol"));
    expect(text()).toContain("Praia do Farol");
    expect(text()).toContain("Beach");
    expect(map().selectedId).toBe("praia-do-farol");
    press("widgets.places.open: Praia do Farol");
    expect(onOpenPlace).toHaveBeenCalledWith("praia-do-farol");
  });

  it("hands a place to the maps app only when asked", async () => {
    const openURL = vi
      .spyOn(Linking, "openURL")
      .mockResolvedValue(undefined as never);
    await open();
    act(() => map().onMarkerPress?.("casa-do-cais"));
    expect(openURL).not.toHaveBeenCalled();
    press("widgets.places.directions: Casa do Cais");
    expect(openURL.mock.calls[0]?.[0]).toContain("-1.26%2C-48.54");
  });

  it("says so when the background map is missing, and keeps the pins", async () => {
    await open();
    act(() => map().onTilesUnavailable?.());
    expect(text()).toContain("widgets.places.mapOffline");
    act(() => map().onMarkerPress?.("casa-do-cais"));
    expect(text()).toContain("Casa do Cais");
  });

  it("lists every place where no map can be drawn", async () => {
    const onOpenPlace = await open();
    act(() => map().onMapUnavailable?.());
    expect(text()).toContain("widgets.places.mapUnavailable");
    for (const { name } of places) expect(text()).toContain(name);
    press("widgets.places.open: Casa do Cais");
    expect(onOpenPlace).toHaveBeenCalledWith("casa-do-cais");
  });

  it("keeps the page's own top, whatever is under it", async () => {
    await open();
    expect(text()).toContain("Places");
    act(() => map().onMapUnavailable?.());
    expect(screen.container.querySelectorAll("h1")).toHaveLength(1);
  });

  it("opens on the place it was asked for", async () => {
    await open({ focus: "casa-do-cais" });
    expect(map().selectedId).toBe("casa-do-cais");
    expect(map().center).toEqual(places[1]!.location);
    expect(map().zoom).toBeGreaterThan(area.zoom);
    expect(text()).toContain("Casa do Cais");
  });

  it("puts the drawing and the list in the place of a blank map", async () => {
    await open({ drawing: <p>the drawn island</p> });
    act(() => map().onTilesUnavailable?.());
    expect(text()).not.toContain("the drawn island");
    act(() => map().onMapBlank?.());
    expect(text()).toContain("the drawn island");
    expect(text()).toContain("widgets.places.mapDrawn");
    for (const { name } of places) expect(text()).toContain(name);
    // The signal may be back: the street map is one tap away.
    view.props = undefined;
    press("widgets.places.mapRetry");
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(view.props).toBeDefined();
    });
    expect(text()).not.toContain("the drawn island");
  });

  it("doesn't leave a visitor waiting for a map that never answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await open({ drawing: <p>the drawn island</p> });
      act(() => vi.advanceTimersByTime(7_900));
      expect(text()).not.toContain("the drawn island");
      act(() => vi.advanceTimersByTime(200));
      expect(text()).toContain("the drawn island");
      expect(text()).toContain("widgets.places.mapDrawn");
      // Each try gets the same time, and a map that came stays.
      press("widgets.places.mapRetry");
      act(() => vi.advanceTimersByTime(7_900));
      act(() => map().onMapDrawn?.());
      act(() => vi.advanceTimersByTime(60_000));
      expect(text()).not.toContain("the drawn island");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the pins on a blank map where there is no drawing", async () => {
    await open();
    act(() => map().onTilesUnavailable?.());
    act(() => map().onMapBlank?.());
    expect(text()).toContain("widgets.places.mapOffline");
    act(() => map().onMarkerPress?.("casa-do-cais"));
    expect(text()).toContain("Casa do Cais");
  });

  it("asks where the visitor is only when the button is pressed", async () => {
    const where = whereIAm();
    await open({ whereIAm: where });
    expect(where.locate).not.toHaveBeenCalled();
    press("widgets.places.whereIAm");
    expect(where.locate).toHaveBeenCalledTimes(1);
  });

  it("says it is finding you, and takes no second press meanwhile", async () => {
    const where = whereIAm({ status: "locating" });
    await open({ whereIAm: where });
    expect(text()).toContain("widgets.places.whereIAmLocating");
    press("widgets.places.whereIAmLocating");
    expect(where.locate).not.toHaveBeenCalled();
  });

  it("marks where the visitor is on the map, without moving the drawing", async () => {
    const position = { lat: -1.25, lng: -48.55 };
    await open({ whereIAm: whereIAm({ position }) });
    expect(map().visitor).toEqual(position);
    expect(map().visitorLabel).toBe("widgets.places.youAreHere");
    // The position is its own prop: the map's drawn center is unchanged.
    expect(map().center).toEqual(area.center);
  });

  it("marks the position it opened with, and asks for no move", async () => {
    // Coming back from a place's page: the position is already known, so the
    // map opens on the place and the visitor is only a mark.
    const position = { lat: -1.25, lng: -48.55 };
    await open({ whereIAm: whereIAm({ position }) });
    expect(map().visitor).toEqual(position);
    expect(map().move).toBe(0);
  });

  it("asks for one move for each press on this page that finds the visitor", async () => {
    const position = { lat: -1.25, lng: -48.55 };
    const { locate, answer } = pressable();
    await open({ whereIAm: whereIAm({ position, locate }) });
    press("widgets.places.whereIAm");
    expect(map().move).toBe(0);
    await answer(true);
    expect(map().move).toBe(1);
    // The same place twice is still a new answer, and a new move.
    press("widgets.places.whereIAm");
    await answer(true);
    expect(map().move).toBe(2);
    // Not found: the map stays where it is.
    press("widgets.places.whereIAm");
    await answer(false);
    expect(map().move).toBe(2);
  });

  it("asks for no move when the answer is to a press on an earlier visit", async () => {
    // Pressed, left the map before the answer, and opened it again.
    const position = { lat: -1.25, lng: -48.55 };
    await open({ whereIAm: whereIAm({ status: "locating" }) });
    screen.rerender(page({ whereIAm: whereIAm({ position }) }));
    expect(map().visitor).toEqual(position);
    expect(map().move).toBe(0);
  });

  it("asks for no move when the press was on another map page", async () => {
    // The app keeps an earlier map page mounted under the open one.
    const position = { lat: -1.25, lng: -48.55 };
    const first = pressable();
    await open({ whereIAm: whereIAm({ position, locate: first.locate }) });
    press("widgets.places.whereIAm");
    await first.answer(true);
    expect(map().move).toBe(1);
    const second = pressable();
    const other = renderWithTheme(
      page({ whereIAm: whereIAm({ position, locate: second.locate }) }),
    );
    try {
      act(() =>
        other.container
          .querySelector<HTMLElement>('[aria-label="widgets.places.whereIAm"]')!
          .click(),
      );
      await second.answer(true);
      // The store tells every page about the new position.
      screen.rerender(
        page({
          whereIAm: whereIAm({
            position: { ...position },
            locate: first.locate,
          }),
        }),
      );
      expect(map().move).toBe(1);
    } finally {
      other.unmount();
    }
  });

  it("doesn't repeat an old move when the map is tried again", async () => {
    const drawing = <p>the drawn island</p>;
    const position = { lat: -1.25, lng: -48.55 };
    const { locate, answer } = pressable();
    await open({ drawing, whereIAm: whereIAm({ position, locate }) });
    press("widgets.places.whereIAm");
    await answer(true);
    expect(map().move).toBe(1);
    act(() => map().onMapBlank?.());
    view.props = undefined;
    press("widgets.places.mapRetry");
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(view.props).toBeDefined();
    });
    expect(map().visitor).toEqual(position);
    expect(map().move).toBe(0);
    // A new press still moves it.
    press("widgets.places.whereIAm");
    await answer(true);
    expect(map().move).toBe(1);
  });

  it("asks for no move when an earlier visit's answer comes after a retry", async () => {
    const drawing = <p>the drawn island</p>;
    const position = { lat: -1.25, lng: -48.55 };
    await open({ drawing, whereIAm: whereIAm({ status: "locating" }) });
    act(() => map().onMapBlank?.());
    view.props = undefined;
    press("widgets.places.mapRetry");
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(view.props).toBeDefined();
    });
    screen.rerender(page({ drawing, whereIAm: whereIAm({ position }) }));
    expect(map().visitor).toEqual(position);
    expect(map().move).toBe(0);
  });

  it("still moves for a press that waited while the map was tried again", async () => {
    // The visitor asked this page and has had no answer yet.
    const drawing = <p>the drawn island</p>;
    const position = { lat: -1.25, lng: -48.55 };
    const { locate, answer } = pressable();
    await open({ drawing, whereIAm: whereIAm({ locate }) });
    press("widgets.places.whereIAm");
    act(() => map().onMapBlank?.());
    view.props = undefined;
    press("widgets.places.mapRetry");
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(view.props).toBeDefined();
    });
    expect(map().move).toBe(0);
    screen.rerender(
      page({ drawing, whereIAm: whereIAm({ position, locate }) }),
    );
    await answer(true);
    expect(map().visitor).toEqual(position);
    expect(map().move).toBe(1);
  });

  it("moves the next map for a press answered while no map was shown", async () => {
    const drawing = <p>the drawn island</p>;
    const position = { lat: -1.25, lng: -48.55 };
    const { locate, answer } = pressable();
    await open({ drawing, whereIAm: whereIAm({ locate }) });
    press("widgets.places.whereIAm");
    act(() => map().onMapBlank?.());
    screen.rerender(
      page({ drawing, whereIAm: whereIAm({ position, locate }) }),
    );
    await answer(true);
    view.props = undefined;
    press("widgets.places.mapRetry");
    await loaded();
    expect(map().visitor).toEqual(position);
    expect(map().move).toBe(1);
  });

  it("keeps a move answered in the same instant the map gives up", async () => {
    const drawing = <p>the drawn island</p>;
    const position = { lat: -1.25, lng: -48.55 };
    const { locate, answer } = pressable();
    await open({ drawing, whereIAm: whereIAm({ position, locate }) });
    // One move the first map does make.
    press("widgets.places.whereIAm");
    await answer(true);
    expect(map().move).toBe(1);
    press("widgets.places.whereIAm");
    await act(async () => {
      map().onMapBlank?.();
      await answer(true);
    });
    expect(text()).toContain("the drawn island");
    view.props = undefined;
    press("widgets.places.mapRetry");
    await loaded();
    expect(map().move).toBe(1);
  });

  it("keeps the move of a press made before the map was there", async () => {
    const position = { lat: -1.25, lng: -48.55 };
    const { locate, answer } = pressable();
    screen = renderWithTheme(page({ whereIAm: whereIAm({ locate }) }));
    // The button is up before the map's code has loaded.
    press("widgets.places.whereIAm");
    screen.rerender(page({ whereIAm: whereIAm({ position, locate }) }));
    await answer(true);
    await loaded();
    expect(map().move).toBe(1);
  });

  it("asks for no move when only the language of the mark changes", async () => {
    const position = { lat: -1.25, lng: -48.55 };
    await open({ whereIAm: whereIAm({ position }) });
    screen.rerender(
      page({
        whereIAm: whereIAm({ position }),
        t: (key) =>
          key === "widgets.places.youAreHere" ? "Você está aqui" : key,
      }),
    );
    expect(map().visitorLabel).toBe("Você está aqui");
    expect(map().move).toBe(0);
  });

  it("says the visitor is outside this map, and places no mark", async () => {
    await open({
      whereIAm: whereIAm({ position: { lat: -1.45, lng: -48.5 } }),
    });
    expect(map().visitor).toBeUndefined();
    expect(map().move).toBe(0);
    expect(text()).toContain("widgets.places.whereIAmOutside");
  });

  it("says when the location was refused, and offers the button again", async () => {
    const where = whereIAm({ status: "refused" });
    await open({ whereIAm: where });
    const message = screen.container.querySelector(
      '[data-testid="where-i-am-message"]',
    );
    expect(message?.textContent).toBe("widgets.places.whereIAmRefused");
    expect(message?.getAttribute("aria-live")).toBe("polite");
    press("widgets.places.whereIAm");
    expect(where.locate).toHaveBeenCalledTimes(1);
  });

  it("says plainly when it couldn't find the visitor", async () => {
    await open({ whereIAm: whereIAm({ status: "unavailable" }) });
    expect(text()).toContain("widgets.places.whereIAmNotFound");
  });

  it("has no button on a device that cannot ask", async () => {
    await open({ whereIAm: whereIAm({ canLocate: false }) });
    expect(
      screen.container.querySelector('[aria-label="widgets.places.whereIAm"]'),
    ).toBeNull();
  });

  it("still says what became of a press after the map fell back to the list", async () => {
    const drawing = <p>the drawn island</p>;
    await open({ drawing, whereIAm: whereIAm() });
    press("widgets.places.whereIAm");
    act(() => map().onMapBlank?.());
    expect(text()).toContain("the drawn island");
    screen.rerender(
      page({ drawing, whereIAm: whereIAm({ status: "refused" }) }),
    );
    const message = screen.container.querySelector(
      '[data-testid="where-i-am-message"]',
    );
    expect(message?.textContent).toBe("widgets.places.whereIAmRefused");
  });

  it("says nothing of the list's order in the list that replaces a lost map", async () => {
    // That list keeps the dataset's order, also for a visitor far away.
    await open({
      drawing: <p>the drawn island</p>,
      whereIAm: whereIAm({ position: { lat: -1.45, lng: -48.5 } }),
    });
    expect(text()).toContain("widgets.places.whereIAmOutside");
    act(() => map().onMapBlank?.());
    expect(text()).toContain("the drawn island");
    expect(text()).not.toContain("widgets.places.whereIAmOutside");
  });

  it("says when the visitor is on the map, only once it looked", async () => {
    const position = { lat: -1.25, lng: -48.55 };
    const drawing = <p>the drawn island</p>;
    await open({ drawing, whereIAm: whereIAm({ status: "locating" }) });
    expect(text()).not.toContain("widgets.places.whereIAmFound");
    screen.rerender(page({ drawing, whereIAm: whereIAm({ position }) }));
    const message = screen.container.querySelector(
      '[data-testid="where-i-am-message"]',
    );
    expect(message?.textContent).toBe("widgets.places.whereIAmFound");
    // The drawing that takes a lost map's place shows no mark.
    act(() => map().onMapBlank?.());
    expect(text()).toContain("the drawn island");
    expect(text()).not.toContain("widgets.places.whereIAmFound");
  });

  it("clears the old answer while it looks again, so a new one is announced", async () => {
    const position = { lat: -1.45, lng: -48.5 };
    await open({ whereIAm: whereIAm({ position }) });
    expect(text()).toContain("widgets.places.whereIAmOutside");
    screen.rerender(
      page({ whereIAm: whereIAm({ position, status: "locating" }) }),
    );
    expect(text()).not.toContain("widgets.places.whereIAmOutside");
    screen.rerender(page({ whereIAm: whereIAm({ position }) }));
    expect(text()).toContain("widgets.places.whereIAmOutside");
  });

  it("has no button in the list a broken map falls back to", async () => {
    await open({ whereIAm: whereIAm() });
    act(() => map().onMapUnavailable?.());
    expect(
      screen.container.querySelector('[aria-label="widgets.places.whereIAm"]'),
    ).toBeNull();
  });
});
