import { z } from "zod";

type WidgetId =
  "places" | "transport" | "tides" | "local-services" | "trails" | "guides";
type Capability = "location" | "maps" | "offlineMaps";
export type WidgetManifest = {
  id: WidgetId;
  version: string;
  capabilities: Capability[];
  nativeDeps: string[];
  configSchema: z.ZodType;
  routes: { pattern: string; titleKey: string }[];
  cards: { titleKey: string; route: string }[];
  stringKeys: string[];
  stories: string[];
  analyticsEvents?: string[];
};

export const WidgetManifest: z.ZodType<WidgetManifest> =
  z.never() as unknown as z.ZodType<WidgetManifest>;
export const capabilityMapping: Record<
  Capability,
  { permissions: string[]; plugins: string[] }
> = {} as Record<Capability, { permissions: string[]; plugins: string[] }>;
export function defineWidget<const T extends WidgetManifest>(_manifest: T): T {
  void [_manifest];
  throw new Error("not implemented");
}
export function validateNativeDeps(
  _manifest: WidgetManifest,
  _dependencies: Record<string, string>,
): void {
  void [_manifest, _dependencies];
  throw new Error("not implemented");
}
