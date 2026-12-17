import {
  DESTINATION_IDS,
  type BoatSchedule,
  type DestinationData,
  type Result,
  type TideSeries,
} from "@guia-la/core";

import type { FixtureProfile } from "./profile";
import * as cotijubaProfile from "./profiles/cotijuba";
import * as serraProfile from "./profiles/serra";

/**
 * All-fixtures API for tests and tools. Production app code must import
 * `@guia-la/fixtures/profile` instead, so this barrel and its sibling dataset
 * never enter a dedicated app bundle.
 */
const PROFILES = [
  cotijubaProfile,
  serraProfile,
] satisfies readonly FixtureProfile[];

export type { DestinationId } from "@guia-la/core/identity";

/** Load and validate one destination from the all-fixtures test registry. */
export function loadDestination(id: string): Result<DestinationData> {
  const profile = profileFor(id);
  if (!profile) return unavailable(id, "destination", DESTINATION_IDS);
  return profile.loadDestination(id);
}

export function loadBoats(id: string): Result<BoatSchedule[]> {
  const available = PROFILES.filter(
    (profile) => profile.fixtureFiles.boats !== undefined,
  ).map((profile) => profile.destinationId);
  const profile = profileFor(id);
  if (!profile || profile.fixtureFiles.boats === undefined) {
    return unavailable(id, "boats", available);
  }
  return profile.loadBoats(id);
}

export function loadTides(id: string): Result<TideSeries[]> {
  const available = PROFILES.filter(
    (profile) => profile.fixtureFiles.tides !== undefined,
  ).map((profile) => profile.destinationId);
  const profile = profileFor(id);
  if (!profile || profile.fixtureFiles.tides === undefined) {
    return unavailable(id, "tides", available);
  }
  return profile.loadTides(id);
}

function profileFor(id: string): FixtureProfile | undefined {
  return PROFILES.find((profile) => profile.destinationId === id);
}

function unavailable(
  id: string,
  kind: string,
  available: readonly string[],
): { ok: false; error: { message: string } } {
  const suffix = kind === "destination" ? "" : ` for ${kind}`;
  return {
    ok: false,
    error: {
      message: `unknown destination "${id}"${suffix} (available: ${available.join(", ")})`,
    },
  };
}
