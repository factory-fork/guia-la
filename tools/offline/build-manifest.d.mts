/** Web App Manifest icon entry. */
export interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose: string;
}

/** Generated Web App Manifest JSON. */
export interface WebAppManifest {
  name: string;
  short_name: string;
  id: string;
  start_url: string;
  scope: string;
  display: "standalone";
  theme_color: string;
  background_color: string;
  icons: ManifestIcon[];
}

export function resolveDestinationId(options?: {
  destinationId?: string;
  env?: Record<string, string | undefined>;
}): string;
export function createManifest(destinationId: string): WebAppManifest;
export function renderIconPng(destinationId: string, size: number): Buffer;
/** Writes manifest.webmanifest and icons into `dist`. */
export function buildManifest(
  dist: string,
  options?: {
    destinationId?: string;
    env?: Record<string, string | undefined>;
  },
): { destinationId: string; manifest: WebAppManifest };
