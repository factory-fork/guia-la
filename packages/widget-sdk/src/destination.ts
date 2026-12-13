export function defineDestination<
  const T extends { id: string; widgets: string[] },
>(_destination: T): T {
  void [_destination];
  throw new Error("not implemented");
}
export function validateDestination(
  _destination: { id: string; widgets: string[] },
  _widgets: Record<string, unknown>,
): void {
  void [_destination, _widgets];
  throw new Error("not implemented");
}
