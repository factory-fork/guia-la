import { describe, expect, it } from "vitest";

import { destinations } from "./destinations.js";
import {
  DEFAULT_DESTINATION_ID,
  DESTINATION_IDS,
  appVariantSchema,
  destinationForVariant,
  destinationIdSchema,
  type DestinationId,
} from "./identity.js";

function rawDestination(id: DestinationId) {
  const definition = destinations[id];
  return {
    destination: {
      id: definition.id,
      name: definition.name,
      defaultLocale: definition.defaultLocale,
      locales: [definition.defaultLocale],
      source: "synthetic",
    },
    categories: [],
    places: [],
  };
}

describe("destination registry", () => {
  it("owns the ids, names, default locales, and default destination", () => {
    expect(DESTINATION_IDS).toEqual(["cotijuba", "serra"]);
    expect(Object.keys(destinations)).toEqual(DESTINATION_IDS);
    expect(destinations.cotijuba).toMatchObject({
      id: "cotijuba",
      name: "Cotijuba",
      defaultLocale: "pt-BR",
    });
    expect(destinations.serra).toMatchObject({
      id: "serra",
      name: "Serra Vidraça",
      defaultLocale: "pt-BR",
    });
    expect(DEFAULT_DESTINATION_ID).toBe("cotijuba");
  });

  it("derives schemas and app variants from the same identity list", () => {
    expect(destinationIdSchema.options).toEqual(DESTINATION_IDS);
    expect(appVariantSchema.options).toEqual([
      "flagship",
      "cotijuba-web",
      "serra-web",
    ]);
    expect(destinationForVariant("flagship")).toBe(DEFAULT_DESTINATION_ID);
    for (const id of DESTINATION_IDS) {
      expect(destinationForVariant(`${id}-web`)).toBe(id);
    }
  });

  it.each(DESTINATION_IDS)(
    "%s has a fixture loader bound to its identity",
    (id) => {
      const result = destinations[id].fixtureLoader.loadDestination(
        rawDestination(id),
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.destination).toMatchObject({
          id: destinations[id].id,
          name: destinations[id].name,
          defaultLocale: destinations[id].defaultLocale,
        });
      }
    },
  );

  it("rejects another destination's fixture identity", () => {
    const result = destinations.cotijuba.fixtureLoader.loadDestination(
      rawDestination("serra"),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toMatch(/cotijuba/i);
      expect(result.error.message).toMatch(/serra/i);
    }
  });
});
