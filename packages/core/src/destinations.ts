import {
  createFixtureLoader,
  type DestinationFixtureLoader,
} from "./fixture-loader";
import {
  destinationDefinitions,
  type DestinationDefinition,
  type DestinationId,
} from "./identity";

export type DestinationRegistryEntry<
  Definition extends DestinationDefinition = DestinationDefinition,
> = Definition & {
  readonly fixtureLoader: DestinationFixtureLoader;
};

function defineDestination<Definition extends DestinationDefinition>(
  definition: Definition,
): DestinationRegistryEntry<Definition> {
  return {
    ...definition,
    fixtureLoader: createFixtureLoader(definition),
  };
}

/**
 * The runtime destination registry. Identity comes only from identity.ts;
 * concrete fixture modules stay out of core and supply their own static JSON.
 */
export const destinations = Object.fromEntries(
  destinationDefinitions.map((definition) => [
    definition.id,
    defineDestination(definition),
  ]),
) as {
  [Id in DestinationId]: DestinationRegistryEntry<
    Extract<DestinationDefinition, { id: Id }>
  >;
};
