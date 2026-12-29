// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  favoritesStorageKey,
  filterActiveFavoriteIds,
  loadFavorites,
  parseFavorites,
  saveFavorites,
  subscribeFavorites,
  toggleFavorite,
  type FavoritesStorage,
} from "./favorites";

function throwingStorage(): FavoritesStorage {
  return {
    getItem: () => {
      throw new Error("SecurityError: storage blocked");
    },
    setItem: () => {
      throw new Error("QuotaExceededError: storage blocked");
    },
  };
}

describe("favorites storage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scopes storage keys per destination", () => {
    expect(favoritesStorageKey("cotijuba")).toBe("guia-la:favorites:cotijuba");
    expect(favoritesStorageKey("serra")).toBe("guia-la:favorites:serra");

    saveFavorites("cotijuba", ["place-a"]);
    saveFavorites("serra", ["place-b"]);

    expect(loadFavorites("cotijuba")).toEqual(["place-a"]);
    expect(loadFavorites("serra")).toEqual(["place-b"]);
  });

  it("persists deduped place ids and toggles them on and off", () => {
    expect(loadFavorites("cotijuba")).toEqual([]);

    expect(toggleFavorite("cotijuba", "p1")).toEqual(["p1"]);
    expect(toggleFavorite("cotijuba", "p2")).toEqual(["p1", "p2"]);
    expect(saveFavorites("cotijuba", ["p1", "p2", "p1", ""])).toEqual([
      "p1",
      "p2",
    ]);
    expect(loadFavorites("cotijuba")).toEqual(["p1", "p2"]);

    expect(toggleFavorite("cotijuba", "p1")).toEqual(["p2"]);
    expect(loadFavorites("cotijuba")).toEqual(["p2"]);
  });

  it("degrades safely on null, corrupted, or non-array stored JSON", () => {
    expect(parseFavorites(null)).toEqual([]);
    expect(parseFavorites("{not json")).toEqual([]);
    expect(parseFavorites('{"a":1}')).toEqual([]);
    expect(parseFavorites("[123, null, \"\", \"ok\", \"ok\"]")).toEqual(["ok"]);

    localStorage.setItem(favoritesStorageKey("cotijuba"), "corrupt!");
    expect(loadFavorites("cotijuba")).toEqual([]);
  });

  it("falls back to in-memory storage when localStorage is unavailable or throws", () => {
    const blocked = throwingStorage();

    expect(loadFavorites("fallback-dest", blocked)).toEqual([]);
    expect(toggleFavorite("fallback-dest", "p-mem", blocked)).toEqual([
      "p-mem",
    ]);
    expect(loadFavorites("fallback-dest", blocked)).toEqual(["p-mem"]);
    expect(toggleFavorite("fallback-dest", "p-mem", blocked)).toEqual([]);
    expect(loadFavorites("fallback-dest", blocked)).toEqual([]);

    expect(loadFavorites("null-dest", null)).toEqual([]);
    saveFavorites("null-dest", ["x"], null);
    expect(loadFavorites("null-dest", null)).toEqual(["x"]);
  });

  it("notifies in-process listeners and cross-tab storage listeners", () => {
    const listener = vi.fn();
    const otherDestListener = vi.fn();
    const unsub = subscribeFavorites("cotijuba", listener);
    const unsubOther = subscribeFavorites("serra", otherDestListener);

    toggleFavorite("cotijuba", "p1");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(otherDestListener).toHaveBeenCalledTimes(0);

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: favoritesStorageKey("cotijuba"),
        newValue: '["p2"]',
      }),
    );
    expect(listener).toHaveBeenCalledTimes(2);
    expect(otherDestListener).toHaveBeenCalledTimes(0);

    // Clearing all site data emits a StorageEvent with key === null.
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect(listener).toHaveBeenCalledTimes(3);
    expect(otherDestListener).toHaveBeenCalledTimes(1);

    unsub();
    unsubOther();
    toggleFavorite("cotijuba", "p2");
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: favoritesStorageKey("cotijuba"),
        newValue: "[]",
      }),
    );
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("ignores stale favorite IDs no longer in the dataset", () => {
    const active = filterActiveFavoriteIds(
      ["removed-place", "p2", "another-gone", "p1", "p2"],
      new Set(["p1", "p2", "p3"]),
    );
    expect(active).toEqual(["p2", "p1"]);
  });
});
