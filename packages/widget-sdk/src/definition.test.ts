import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  WidgetManifest,
  capabilityMapping,
  defineWidget,
  validateNativeDeps,
} from "./index.js";

const manifest = {
  id: "places",
  version: "1.0.0",
  capabilities: ["location", "maps", "offlineMaps"],
  nativeDeps: ["expo-location"],
  configSchema: z.object({}),
  routes: [{ pattern: "/widgets/places", titleKey: "widgets.places.title" }],
  cards: [{ titleKey: "widgets.places.title", route: "/widgets/places" }],
  stringKeys: ["widgets.places.title"],
  stories: ["places.stories.tsx"],
} satisfies WidgetManifest;

describe("WidgetManifest", () => {
  it("accepts a complete manifest with all v1 capabilities", () => {
    expect(WidgetManifest.safeParse(manifest).success).toBe(true);
  });

  it.each([
    ["id", { id: "Bad_Id" }],
    ["id", { id: "unknown-widget" }],
    ["capabilities", { capabilities: ["camera"] }],
    ["routes", { routes: undefined }],
    ["configSchema", { configSchema: { parse: () => ({}) } }],
    ["analyticsEvents", { analyticsEvents: ["view"] }],
  ])("rejects invalid %s and names the field", (field, changes) => {
    const result = WidgetManifest.safeParse({ ...manifest, ...changes });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.some((issue) => issue.path[0] === field)).toBe(
        true,
      );
  });

  it.each([
    "id",
    "version",
    "capabilities",
    "nativeDeps",
    "configSchema",
    "routes",
    "cards",
    "stringKeys",
    "stories",
  ])("requires %s", (field) => {
    const input = { ...manifest } as Record<string, unknown>;
    delete input[field];
    const result = WidgetManifest.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.some((issue) => issue.path[0] === field)).toBe(
        true,
      );
  });

  it("accepts an explicitly empty analyticsEvents array", () => {
    expect(
      WidgetManifest.safeParse({ ...manifest, analyticsEvents: [] }).success,
    ).toBe(true);
  });

  it("owns a mapping for exactly the v1 capabilities", () => {
    expect(Object.keys(capabilityMapping).sort()).toEqual(
      ["location", "maps", "offlineMaps"].sort(),
    );
    for (const entry of Object.values(capabilityMapping)) {
      expect(Array.isArray(entry.permissions)).toBe(true);
      expect(Array.isArray(entry.plugins)).toBe(true);
    }
  });

  it("validates native dependencies against the package dependencies", () => {
    const valid = manifest;
    expect(() =>
      validateNativeDeps(valid, { "expo-location": "^1.0.0" }),
    ).not.toThrow();
    expect(() => validateNativeDeps(valid, {})).toThrow(/expo-location/);
  });

  it("returns a valid widget definition", () => {
    const valid = manifest;
    expect(defineWidget(valid).id).toBe("places");
  });

  it("rejects a card route that does not match any route pattern via defineWidget", () => {
    const invalid = {
      ...manifest,
      routes: [
        { pattern: "/widgets/places", titleKey: "widgets.places.title" },
      ],
      cards: [{ titleKey: "widgets.places.title", route: "/widgets/plces" }],
    };
    let error: unknown;
    try {
      defineWidget(invalid);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(z.ZodError);
    expect((error as z.ZodError).issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["cards", 0, "route"],
          message: expect.stringContaining("/widgets/plces"),
        }),
      ]),
    );
    const parsed = WidgetManifest.safeParse(invalid);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["cards", 0, "route"],
            message: expect.stringContaining("/widgets/plces"),
          }),
        ]),
      );
    }
  });

  it("accepts a card whose route matches one of the manifest route patterns", () => {
    const valid = {
      ...manifest,
      routes: [
        { pattern: "/widgets/places", titleKey: "widgets.places.title" },
        { pattern: "/widgets/places/[id]", titleKey: "widgets.places.detail" },
      ],
      cards: [
        { titleKey: "widgets.places.detail", route: "/widgets/places/[id]" },
      ],
    };
    expect(defineWidget(valid).cards[0]?.route).toBe("/widgets/places/[id]");
    expect(WidgetManifest.safeParse(valid).success).toBe(true);
  });

  it("reports the index and route when a later card does not match any route pattern", () => {
    const invalid = {
      ...manifest,
      routes: [
        { pattern: "/widgets/places", titleKey: "widgets.places.title" },
      ],
      cards: [
        { titleKey: "widgets.places.title", route: "/widgets/places" },
        { titleKey: "widgets.places.title", route: "/widgets/missing" },
      ],
    };
    let error: unknown;
    try {
      defineWidget(invalid);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(z.ZodError);
    expect((error as z.ZodError).issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["cards", 1, "route"],
          message: expect.stringContaining("/widgets/missing"),
        }),
      ]),
    );
  });

  it("accepts a manifest with empty cards", () => {
    const valid = { ...manifest, cards: [] };
    expect(defineWidget(valid).cards).toEqual([]);
    expect(WidgetManifest.safeParse(valid).success).toBe(true);
  });

  it("keeps WidgetManifest.pick working for config schemas and subsets", () => {
    const emptySchema = WidgetManifest.pick({});
    expect(emptySchema).toBeInstanceOf(z.ZodType);
    expect(emptySchema.safeParse({}).success).toBe(true);

    const idSchema = WidgetManifest.pick({ id: true });
    expect(idSchema.safeParse({ id: "places" }).success).toBe(true);
    expect(idSchema.safeParse({ id: "unknown-widget" }).success).toBe(false);
  });
});
