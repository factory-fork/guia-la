// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A non-literal specifier keeps the red test compiling before the module
// exists; it still fails when the import is resolved at run time.
const store = (await import("./where-i-am" as string)) as {
  askWhereYouAre: () => void;
  canAskWhereYouAre: () => boolean;
  getWhereIAm: () => {
    status: string;
    position?: { lat: number; lng: number };
  };
  getWhereIAmAnswers: () => number;
  resetWhereIAm: () => void;
};
const {
  askWhereYouAre,
  canAskWhereYouAre,
  getWhereIAm,
  getWhereIAmAnswers,
  resetWhereIAm,
} = store;

/**
 * Failure class served: the site asks for the visitor's location too early,
 * more than once per press, keeps asking after a failure, or leaves the
 * position somewhere it can be read later.
 */
type Asked = {
  success: (position: GeolocationPosition) => void;
  failure: (error: GeolocationPositionError) => void;
  options?: PositionOptions;
};
let asked: Asked[];
let watch: ReturnType<typeof vi.fn>;

const geolocation = () => ({
  getCurrentPosition: (
    success: Asked["success"],
    failure: Asked["failure"],
    options?: PositionOptions,
  ) => asked.push({ success, failure, options }),
  watchPosition: watch,
});

const found = (lat: number, lng: number) =>
  ({
    coords: { latitude: lat, longitude: lng },
  }) as GeolocationPosition;

const failed = (code: number) => ({ code }) as GeolocationPositionError;

beforeEach(() => {
  resetWhereIAm();
  asked = [];
  watch = vi.fn();
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: geolocation(),
  });
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  resetWhereIAm();
  delete (navigator as { geolocation?: unknown }).geolocation;
});

describe("where I am", () => {
  it("asks nothing before the press", () => {
    expect(asked).toHaveLength(0);
    expect(getWhereIAm()).toEqual({ status: "idle" });
  });

  it("asks once per press, with the agreed options, and never watches", () => {
    askWhereYouAre();
    expect(asked).toHaveLength(1);
    expect(asked[0]?.options).toEqual({
      enableHighAccuracy: true,
      timeout: 15_000,
      maximumAge: 60_000,
    });
    // Waiting: a second press changes nothing.
    askWhereYouAre();
    expect(asked).toHaveLength(1);
    expect(watch).not.toHaveBeenCalled();
  });

  it("keeps the position in memory only", () => {
    const address = location.href;
    askWhereYouAre();
    asked[0]!.success(found(-1.25, -48.55));
    expect(getWhereIAm()).toEqual({
      status: "idle",
      position: { lat: -1.25, lng: -48.55 },
    });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
    expect(location.href).toBe(address);
  });

  it("tells a refusal from a position it couldn't find", () => {
    askWhereYouAre();
    asked[0]!.failure(failed(1));
    expect(getWhereIAm().status).toBe("refused");
    askWhereYouAre();
    asked[1]!.failure(failed(3));
    expect(getWhereIAm().status).toBe("unavailable");
  });

  it("counts each successful answer, even the same place twice", () => {
    askWhereYouAre();
    asked[0]!.success(found(-1.25, -48.55));
    expect(getWhereIAmAnswers()).toBe(1);
    // The browser may answer from its cache: the place did not change, but
    // this is still a new answer to a new press.
    askWhereYouAre();
    asked[1]!.success(found(-1.25, -48.55));
    expect(getWhereIAmAnswers()).toBe(2);
    // A failure is no answer.
    askWhereYouAre();
    asked[2]!.failure(failed(3));
    expect(getWhereIAmAnswers()).toBe(2);
    resetWhereIAm();
    expect(getWhereIAmAnswers()).toBe(0);
  });

  it("can ask again after a failure", () => {
    askWhereYouAre();
    asked[0]!.failure(failed(3));
    askWhereYouAre();
    expect(asked).toHaveLength(2);
    asked[1]!.success(found(-1.26, -48.54));
    expect(getWhereIAm().position).toEqual({ lat: -1.26, lng: -48.54 });
    expect(getWhereIAm().status).toBe("idle");
  });

  it("knows a device that cannot ask, and does nothing there", () => {
    // A native app's navigator has no geolocation at all.
    vi.stubGlobal("navigator", {});
    try {
      expect(canAskWhereYouAre()).toBe(false);
      askWhereYouAre();
      expect(asked).toHaveLength(0);
      expect(getWhereIAm().status).toBe("unavailable");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
