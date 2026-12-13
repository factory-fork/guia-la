import type { WidgetFlags } from "../data/flag-fixture";

export function applyWidgetFlags<Widget>(
  registry: Readonly<Record<string, Widget>>,
  flags: WidgetFlags,
  order: readonly string[] = [],
): Readonly<Record<string, Widget>> {
  void [flags, order];
  return registry;
}
