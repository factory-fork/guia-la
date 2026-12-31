// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tileSourceSchema } from "./contract";
import { openFreeMapLiberty } from "./tile-sources";

type Handler = (event?: unknown) => void;

const maps: FakeMap[] = [];
const markers: FakeMarker[] = [];

class FakeMap {
  options: Record<string, unknown>;
  handlers = new Map<string, Handler[]>();
  sources: Array<[string, unknown]> = [];
  layers: unknown[] = [];
  styles: unknown[] = [];
  /** Every request to move the map, in order. */
  moves: Array<{
    kind: "easeTo" | "jumpTo";
    options: Record<string, unknown>;
  }> = [];
  removed = false;
  constructor(options: Record<string, unknown>) {
    this.options = options;
    maps.push(this);
  }
  easeTo(options: Record<string, unknown>) {
    this.moves.push({ kind: "easeTo", options });
  }
  jumpTo(options: Record<string, unknown>) {
    this.moves.push({ kind: "jumpTo", options });
  }
  on(event: string, handler: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    return this;
  }
  emit(event: string, payload?: unknown) {
    for (const handler of this.handlers.get(event) ?? []) handler(payload);
  }
  setStyle(style: unknown) {
    this.styles.push(style);
    this.sources = [];
    this.layers = [];
  }
  getSource(id: string) {
    return this.sources.find(([sourceId]) => sourceId === id)?.[1];
  }
  addSource(id: string, source: unknown) {
    this.sources.push([id, source]);
  }
  addLayer(layer: unknown) {
    this.layers.push(layer);
  }
  remove() {
    this.removed = true;
  }
}

class FakeMarker {
  element: HTMLElement;
  lngLat: [number, number] | undefined;
  map: FakeMap | undefined;
  constructor(options: { element: HTMLElement }) {
    this.element = options.element;
    markers.push(this);
  }
  setLngLat(lngLat: [number, number]) {
    this.lngLat = lngLat;
    return this;
  }
  addTo(map: FakeMap) {
    // MapLibre places the marker right here, so one without a position throws.
    if (!this.lngLat) throw new Error("addTo before setLngLat");
    this.map = map;
    return this;
  }
  remove() {
    this.map = undefined;
  }
}

const library = vi.hoisted(() => ({ worker: "", noWebGl: false }));
vi.mock("maplibre-gl", () => ({
  Map: function (options: Record<string, unknown>) {
    if (library.noWebGl) throw new Error("Failed to initialize WebGL");
    return new FakeMap(options);
  },
  Marker: FakeMarker,
  setWorkerUrl: (url: string) => (library.worker = url),
}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

const { MapView } = await import("./map.web");

const farol = { id: "praia-do-farol", position: { lat: -1.23, lng: -48.55 } };
const vai = { id: "vai-quem-quer", position: { lat: -1.26, lng: -48.54 } };

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  library.noWebGl = false;
  maps.length = 0;
  markers.length = 0;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: Record<string, unknown>) {
  act(() => {
    root.render(createElement(MapView, props as never));
  });
}

const base = {
  mode: "interactive",
  center: { lat: -1.24, lng: -48.55 },
  zoom: 13,
  markers: [farol, vai],
  tiles: openFreeMapLiberty,
};

describe("openFreeMapLiberty", () => {
  it("is a valid tile source on OpenFreeMap with OSM attribution", () => {
    expect(tileSourceSchema.safeParse(openFreeMapLiberty).success).toBe(true);
    expect(openFreeMapLiberty.styleUrl).toBe(
      "https://tiles.openfreemap.org/styles/liberty",
    );
    expect(openFreeMapLiberty.attribution).toMatch(/OpenStreetMap/);
    expect(openFreeMapLiberty.attribution).toMatch(/OpenMapTiles/);
  });
});

describe("web MapView", () => {
  it("creates one MapLibre map with the style, center, zoom and attribution", () => {
    render(base);
    expect(maps).toHaveLength(1);
    const options = maps[0]!.options;
    expect(options.style).toBe(openFreeMapLiberty.styleUrl);
    expect(options.center).toEqual([-48.55, -1.24]);
    expect(options.zoom).toBe(13);
    expect(options.attributionControl).toEqual({
      customAttribution: openFreeMapLiberty.attribution,
    });
    expect(options.container).toBeInstanceOf(HTMLElement);
  });

  it("places one marker per place at [lng, lat]", () => {
    render(base);
    expect(markers.map((m) => m.lngLat)).toEqual([
      [-48.55, -1.23],
      [-48.54, -1.26],
    ]);
    expect(markers.every((m) => m.map === maps[0])).toBe(true);
  });

  it("reports the marker id when a marker is pressed", () => {
    const onMarkerPress = vi.fn();
    render({ ...base, onMarkerPress });
    act(() => markers[1]!.element.click());
    expect(onMarkerPress).toHaveBeenCalledWith("vai-quem-quer");
  });

  it("makes markers keyboard-reachable buttons", () => {
    render(base);
    expect(markers[0]!.element.tagName).toBe("BUTTON");
    expect(markers[0]!.element.getAttribute("data-marker-id")).toBe(
      "praia-do-farol",
    );
  });

  it("names each pin after its place", () => {
    render({ ...base, markers: [{ ...farol, label: "Praia do Farol" }] });
    expect(markers[0]!.element.getAttribute("aria-label")).toBe(
      "Praia do Farol",
    );
  });

  it("gives a marker its kind color and icon when supplied", () => {
    render({
      ...base,
      markers: [
        {
          ...farol,
          label: "Casa de Cultura",
          color: "#7B2D6E",
          icon: "culture",
        },
      ],
    });
    const el = markers[0]!.element;
    expect(el.getAttribute("data-marker-kind")).toBe("culture");
    expect(el.style.getPropertyValue("--guia-pin")).toBe("#7B2D6E");
    expect(el.style.getPropertyValue("--guia-pin-selected")).toBe("#7B2D6E");
    expect(el.innerHTML).toContain("M3 9l9-5 9 5H3z");
  });

  it("gives a selected kind-colored marker a visual ring cue beyond scale", () => {
    render({
      ...base,
      selectedId: farol.id,
      markers: [
        {
          ...farol,
          label: "Casa de Cultura",
          color: "#7B2D6E",
          icon: "culture",
        },
      ],
    });
    const el = markers[0]!.element;
    expect(el.getAttribute("aria-pressed")).toBe("true");
    expect(el.style.getPropertyValue("--guia-pin")).toBe("#7B2D6E");
    expect(el.querySelector("path.guia-la-pin-body")).not.toBeNull();
    const css = container.querySelector("style")?.textContent ?? "";
    expect(css).toMatch(
      /\[aria-pressed="true"\]\s+\.guia-la-pin-body\{[^}]*stroke:[^;}]+;[^}]*stroke-width:[^;}]+/,
    );
  });

  it("highlights the chosen pin without drawing the map again", () => {
    render(base);
    render({ ...base, selectedId: "vai-quem-quer" });
    expect(maps).toHaveLength(1);
    const pressed = () =>
      markers.map((m) => m.element.getAttribute("aria-pressed"));
    expect(pressed()).toEqual(["false", "true"]);
    render({ ...base, selectedId: undefined });
    expect(pressed()).toEqual(["false", "false"]);
  });

  it("changes the pins without drawing the map again", () => {
    render(base);
    render({ ...base, markers: [vai], selectedId: vai.id });
    expect(maps).toHaveLength(1);
    expect(maps[0]!.removed).toBe(false);
    const shown = markers.filter(({ map }) => map === maps[0]);
    expect(shown.map(({ element }) => element.dataset.markerId)).toEqual([
      vai.id,
    ]);
    expect(shown[0]!.element.getAttribute("aria-pressed")).toBe("true");
  });

  it("marks where the visitor is, apart from the pins, and moves there", () => {
    render({
      ...base,
      visitor: { lat: -1.25, lng: -48.56 },
      visitorLabel: "You are here",
      move: 1,
    });
    expect(maps).toHaveLength(1);
    const visitor = markers.at(-1)!;
    expect(visitor.element.dataset.visitor).toBe("true");
    // A different shape, not only a different color.
    expect(visitor.element.tagName).not.toBe("BUTTON");
    expect(visitor.element.className).not.toContain("guia-la-pin");
    expect(visitor.element.getAttribute("role")).toBe("img");
    expect(visitor.element.getAttribute("aria-label")).toBe("You are here");
    expect(visitor.lngLat).toEqual([-48.56, -1.25]);
    expect(maps[0]!.moves).toEqual([
      { kind: "easeTo", options: { center: [-48.56, -1.25], duration: 600 } },
    ]);
  });

  it("moves to a new visitor without drawing the map again", () => {
    render({
      ...base,
      visitor: { lat: -1.25, lng: -48.56 },
      visitorLabel: "You are here",
      move: 1,
    });
    render({
      ...base,
      visitor: { lat: -1.26, lng: -48.55 },
      visitorLabel: "You are here",
      move: 2,
    });
    expect(maps).toHaveLength(1);
    expect(maps[0]!.removed).toBe(false);
    expect(maps[0]!.moves.map(({ kind }) => kind)).toEqual([
      "easeTo",
      "easeTo",
    ]);
    expect(maps[0]!.moves.at(-1)?.options.center).toEqual([-48.55, -1.26]);
    // One visitor mark, not one per move.
    expect(
      markers.filter(({ element }) => element.dataset.visitor === "true"),
    ).toHaveLength(1);
  });

  it("jumps to the visitor when motion is reduced", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
    }));
    try {
      render({
        ...base,
        visitor: { lat: -1.25, lng: -48.56 },
        visitorLabel: "You are here",
        move: 1,
      });
      expect(maps[0]!.moves).toEqual([
        { kind: "jumpTo", options: { center: [-48.56, -1.25] } },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("marks a visitor it already knows without moving to it", () => {
    // Opened on a place's page: the map starts there and the visitor is only
    // a mark. No press was made here, so nothing moves.
    render({
      ...base,
      visitor: { lat: -1.25, lng: -48.56 },
      visitorLabel: "You are here",
    });
    expect(maps).toHaveLength(1);
    const visitor = markers.at(-1)!;
    expect(visitor.element.dataset.visitor).toBe("true");
    expect(visitor.lngLat).toEqual([-48.56, -1.25]);
    expect(maps[0]!.moves).toEqual([]);
  });

  it("moves once for each request, even to the same place", () => {
    const visitor = { lat: -1.25, lng: -48.56 };
    render({ ...base, visitor, visitorLabel: "You are here", move: 1 });
    // A second press may get the same coordinates from the browser's cache.
    render({
      ...base,
      visitor: { ...visitor },
      visitorLabel: "You are here",
      move: 2,
    });
    expect(maps).toHaveLength(1);
    expect(maps[0]!.moves).toEqual([
      { kind: "easeTo", options: { center: [-48.56, -1.25], duration: 600 } },
      { kind: "easeTo", options: { center: [-48.56, -1.25], duration: 600 } },
    ]);
  });

  it("moves on its first render when the press came before it", () => {
    // The map's code was still loading at the press: the first render already
    // carries the request.
    render({
      ...base,
      visitor: { lat: -1.25, lng: -48.56 },
      visitorLabel: "You are here",
      move: 1,
    });
    expect(maps[0]!.moves).toEqual([
      { kind: "easeTo", options: { center: [-48.56, -1.25], duration: 600 } },
    ]);
  });

  it("keeps its mark and repeats no old move when it is built again", () => {
    const visitor = { lat: -1.25, lng: -48.56 };
    render({ ...base, visitor, visitorLabel: "You are here", move: 1 });
    expect(maps[0]!.moves).toHaveLength(1);
    // A new center changes the serialized drawing props: a new map.
    render({
      ...base,
      center: { lat: -1.3, lng: -48.57 },
      visitor,
      visitorLabel: "You are here",
      move: 1,
    });
    expect(maps).toHaveLength(2);
    expect(maps[1]!.moves).toEqual([]);
    const marked = markers.filter(
      ({ map, element }) =>
        map === maps[1] && element.dataset.visitor === "true",
    );
    expect(marked).toHaveLength(1);
    expect(marked[0]!.element.dataset.visitor).toBe("true");
    expect(marked[0]!.lngLat).toEqual([-48.56, -1.25]);
  });

  it("never moves for a new label alone", () => {
    const visitor = { lat: -1.25, lng: -48.56 };
    render({
      ...base,
      visitor,
      visitorLabel: "You are here",
      move: 1,
    });
    render({
      ...base,
      visitor,
      visitorLabel: "Você está aqui",
      move: 1,
    });
    expect(maps).toHaveLength(1);
    expect(maps[0]!.moves).toHaveLength(1);
    const mark = markers
      .filter(({ element }) => element.dataset.visitor === "true")
      .at(-1)!;
    expect(mark.element.getAttribute("aria-label")).toBe("Você está aqui");
  });

  it("moves nothing when there is no visitor to mark", () => {
    // Outside the map's bounds the widget passes no visitor: no mark, no move.
    render({ ...base, move: 1 });
    expect(maps[0]!.moves).toEqual([]);
  });

  it("keeps the visitor inside the area", () => {
    const bounds = { west: -48.6, south: -1.3, east: -48.5, north: -1.2 };
    render({ ...base, bounds });
    expect(maps[0]!.options.maxBounds).toEqual([
      [-48.6, -1.3],
      [-48.5, -1.2],
    ]);
  });

  it("loads its worker from the site", () => {
    expect(library.worker).toMatch(/^\/map\/.+\.mjs$/);
  });

  it("says so when the browser cannot draw a map", () => {
    library.noWebGl = true;
    const onMapUnavailable = vi.fn();
    const onTilesUnavailable = vi.fn();
    render({ ...base, onMapUnavailable, onTilesUnavailable });
    expect(onMapUnavailable).toHaveBeenCalledTimes(1);
    expect(onTilesUnavailable).not.toHaveBeenCalled();
  });

  it("adds trail lines as GeoJSON once the style loads", () => {
    const line = {
      type: "LineString",
      coordinates: [
        [-43.9, -19.9],
        [-43.91, -19.91],
      ],
    };
    render({ ...base, lines: [line] });
    expect(maps[0]!.sources).toHaveLength(0);
    act(() => maps[0]!.emit("style.load"));
    expect(maps[0]!.sources).toEqual([
      ["guia-la-line-0", { type: "geojson", data: line }],
    ]);
    expect(maps[0]!.layers).toHaveLength(1);
  });

  it("keeps trail lines when the remote style fails to load", () => {
    const line = {
      type: "LineString",
      coordinates: [
        [-43.9, -19.9],
        [-43.91, -19.91],
      ],
    };
    const onTilesUnavailable = vi.fn();
    render({ ...base, lines: [line], onTilesUnavailable });
    act(() => maps[0]!.emit("error", { error: new Error("style 503") }));
    expect(onTilesUnavailable).toHaveBeenCalledTimes(1);
    expect(maps[0]!.styles).toEqual([{ version: 8, sources: {}, layers: [] }]);
    act(() => maps[0]!.emit("style.load"));
    expect(maps[0]!.sources).toEqual([
      ["guia-la-line-0", { type: "geojson", data: line }],
    ]);
  });

  it("keeps the remote style when only tiles fail after it loaded", () => {
    render(base);
    act(() => maps[0]!.emit("style.load"));
    act(() => maps[0]!.emit("error", { error: new Error("tile 503") }));
    expect(maps[0]!.styles).toEqual([]);
  });

  it("tells the caller when tiles fail and keeps markers usable", () => {
    const onTilesUnavailable = vi.fn();
    const onMarkerPress = vi.fn();
    render({ ...base, onTilesUnavailable, onMarkerPress });
    act(() => maps[0]!.emit("error", { error: new Error("tile 503") }));
    expect(onTilesUnavailable).toHaveBeenCalledTimes(1);
    act(() => maps[0]!.emit("error", { error: new Error("tile 503") }));
    expect(onTilesUnavailable).toHaveBeenCalledTimes(1);
    act(() => markers[0]!.element.click());
    expect(onMarkerPress).toHaveBeenCalledWith("praia-do-farol");
  });

  it("says that the map is blank only when nothing of it was drawn", () => {
    const onMapBlank = vi.fn();
    render({ ...base, onMapBlank });
    const fail = () => maps[0]!.emit("error", { error: new Error("503") });
    const drawn = { dataType: "source", tile: { state: "loaded" } };
    act(() => maps[0]!.emit("style.load"));
    act(() => maps[0]!.emit("idle"));
    // One part that is missing doesn't take the rest of the map away.
    act(() => maps[0]!.emit("data", drawn));
    act(fail);
    act(() => maps[0]!.emit("idle"));
    expect(onMapBlank).not.toHaveBeenCalled();
  });

  it("says once when the first of the map is there, whatever the lines did", () => {
    const onMapDrawn = vi.fn();
    render({ ...base, onMapDrawn });
    const tile = (sourceId: string) =>
      maps[0]!.emit("data", {
        dataType: "source",
        sourceId,
        tile: { state: "loaded" },
      });
    act(() => maps[0]!.emit("style.load"));
    act(() => tile("guia-la-line-0"));
    expect(onMapDrawn).not.toHaveBeenCalled();
    act(() => tile("openmaptiles"));
    act(() => tile("openmaptiles"));
    act(() => maps[0]!.emit("idle"));
    expect(onMapDrawn).toHaveBeenCalledTimes(1);
  });

  it("counts a map that needs no tiles as drawn, once it is quiet", () => {
    const onMapDrawn = vi.fn();
    render({ ...base, onMapDrawn });
    act(() => maps[0]!.emit("style.load"));
    expect(onMapDrawn).not.toHaveBeenCalled();
    act(() => maps[0]!.emit("idle"));
    expect(onMapDrawn).toHaveBeenCalledTimes(1);
  });

  it.each(["style", "tiles"])("says once that no %s came", (what) => {
    const onMapBlank = vi.fn();
    render({ ...base, onMapBlank });
    if (what === "tiles") act(() => maps[0]!.emit("style.load"));
    for (let i = 0; i < 2; i += 1) {
      act(() => maps[0]!.emit("error", { error: new Error("503") }));
      act(() => maps[0]!.emit("data", { dataType: "style" }));
      act(() => maps[0]!.emit("idle"));
    }
    expect(onMapBlank).toHaveBeenCalledTimes(1);
  });

  it("removes the map on unmount", () => {
    render(base);
    act(() => root.render(createElement("div")));
    expect(maps[0]!.removed).toBe(true);
  });

  it("creates no MapLibre map in static mode", () => {
    render({ ...base, mode: "static" });
    expect(maps).toHaveLength(0);
  });

  it("refuses props that break the contract", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() =>
      render({
        ...base,
        tiles: {
          ...openFreeMapLiberty,
          styleUrl: "https://tile.openstreetmap.org/x.json",
        },
      }),
    ).toThrow();
    spy.mockRestore();
    expect(maps).toHaveLength(0);
  });
});
