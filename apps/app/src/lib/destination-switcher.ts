import type { FixtureDestinationKey } from "../config/env";

export const DESTINATION_STORAGE_KEY = "guia.la.destination";

type DestinationStorage = Pick<Storage, "getItem" | "setItem">;

export function selectDestinationWidgets<T>(
  destination: FixtureDestinationKey,
  registry: Readonly<Record<string, T>>,
): Readonly<Record<string, T>> {
  void [destination, registry];
  return {};
}

export function destinationTheme(
  destination: FixtureDestinationKey,
): FixtureDestinationKey | undefined {
  void [destination];
  return undefined;
}

export function saveDestination(
  storage: DestinationStorage,
  destination: FixtureDestinationKey,
): void {
  void [storage, destination];
}

export function initialDestination(
  storage: DestinationStorage,
  search: string,
): FixtureDestinationKey | undefined {
  void [storage, search];
  return undefined;
}
