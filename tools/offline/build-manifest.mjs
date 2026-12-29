#!/usr/bin/env node
// Writes the per-destination Web App Manifest and generated PNG icons into a
// finished web export (issue #233). Pure Node (node:zlib + CRC32); no external
// dependencies or network fetches.
//
// Usage: node tools/offline/build-manifest.mjs [dist] [--destination <id>]
//   (defaults: apps/app/dist, destination from APP_VARIANT or default)
//
// Reads destination names/defaultLocale from @guia-la/core/identity and theme
// colors from @guia-la/ui theme presets so no brand literal is duplicated here.
// The generated geometric icons are deterministic placeholders derived from
// each destination's palette until final artwork from #216 lands.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

import {
  APP_VARIANTS,
  DEFAULT_DESTINATION_ID,
  DESTINATION_IDS,
  destinationDefinitions,
  destinationForVariant,
} from "../../packages/core/src/identity.ts";
import { themePresets } from "../../packages/ui/src/theme/presets.ts";

const here = dirname(fileURLToPath(import.meta.url));
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function hexToRgb(hex) {
  const clean = hex.replace(/^#/, "");
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function mixRgb(a, b, t) {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * clamped,
    a[1] + (b[1] - a[1]) * clamped,
    a[2] + (b[2] - a[2]) * clamped,
  ];
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function smoothCoverage(distance, aa) {
  return clamp01(0.5 - distance / aa);
}

function blend(dst, src, alpha) {
  if (alpha <= 0) return dst;
  if (alpha >= 1) return src;
  return [
    dst[0] + (src[0] - dst[0]) * alpha,
    dst[1] + (src[1] - dst[1]) * alpha,
    dst[2] + (src[2] - dst[2]) * alpha,
  ];
}

function shortNameFor(name) {
  return name.length <= 12 ? name : name.split(/\s+/)[0];
}

function getDefinition(destinationId) {
  const found = destinationDefinitions.find((d) => d.id === destinationId);
  if (!found) {
    throw new Error(
      `unknown destination "${destinationId}" (expected one of: ${DESTINATION_IDS.join(", ")})`,
    );
  }
  return found;
}

/** Resolve which destination to build a manifest and icons for. */
export function resolveDestinationId({
  destinationId,
  env = process.env,
} = {}) {
  if (destinationId !== undefined) {
    if (!DESTINATION_IDS.includes(destinationId)) {
      throw new Error(
        `invalid destination "${destinationId}" (expected one of: ${DESTINATION_IDS.join(", ")})`,
      );
    }
    return destinationId;
  }
  const variant = env.APP_VARIANT;
  if (variant !== undefined && variant !== "") {
    if (!APP_VARIANTS.includes(variant)) {
      throw new Error(
        `invalid APP_VARIANT "${variant}" (expected one of: ${APP_VARIANTS.join(", ")})`,
      );
    }
    return destinationForVariant(variant);
  }
  return DEFAULT_DESTINATION_ID;
}

/** Build the Web App Manifest JSON object for a destination. */
export function createManifest(destinationId) {
  const definition = getDefinition(destinationId);
  const colors = themePresets[destinationId].colors.light;
  return {
    name: definition.name,
    short_name: shortNameFor(definition.name),
    id: "/",
    start_url: `/${definition.defaultLocale}`,
    scope: "/",
    display: "standalone",
    theme_color: colors.primary,
    background_color: colors.background,
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

/**
 * Render a deterministic, opaque RGB PNG icon (color type 2, 8-bit) for a
 * destination using its light theme tokens. All foreground geometry sits
 * inside the central safe zone so the icon works as `any`, `maskable`, and
 * `apple-touch-icon`.
 */
export function renderIconPng(destinationId, size) {
  getDefinition(destinationId);
  if (!Number.isInteger(size) || size < 16) {
    throw new Error(`invalid icon size: ${size}`);
  }
  const colors = themePresets[destinationId].colors.light;
  const top = hexToRgb(colors.primary);
  const bottom = hexToRgb(colors.bar);
  const sun = hexToRgb(colors.highlight);
  const warm = hexToRgb(colors.next);
  const light = hexToRgb(colors.background);
  const soft = hexToRgb(colors.soft);
  const aa = 1.25 / size;

  const raw = Buffer.alloc(size * (1 + size * 3));
  let offset = 0;

  for (let py = 0; py < size; py++) {
    raw[offset++] = 0; // PNG filter: None
    const y = (py + 0.5) / size;
    const bgRow = mixRgb(top, bottom, y * 0.85);

    for (let px = 0; px < size; px++) {
      const x = (px + 0.5) / size;
      let color = bgRow;

      if (destinationId === "cotijuba") {
        // Warm sun disc above calm island silhouette and twin wave arcs.
        const sunDist = Math.hypot(x - 0.5, y - 0.39) - 0.145;
        color = blend(color, sun, smoothCoverage(sunDist, aa));

        // Soft warm horizon glow bar under the sun.
        const horizonCenter = 0.555;
        const horizonHalfW = 0.255;
        const horizonHalfH = 0.022;
        const hdx = Math.abs(x - 0.5) - horizonHalfW;
        const hdy = Math.abs(y - horizonCenter) - horizonHalfH;
        const horizonDist =
          Math.hypot(Math.max(hdx, 0), Math.max(hdy, 0)) +
          Math.min(Math.max(hdx, hdy), 0) -
          0.01;
        color = blend(color, warm, smoothCoverage(horizonDist, aa) * 0.92);

        // Two gentle river waves kept inside the maskable safe zone.
        if (x >= 0.22 && x <= 0.78) {
          const edgeFade = smoothCoverage(Math.abs(x - 0.5) - 0.26, aa * 2);
          const wave1Y =
            0.635 + Math.sin(((x - 0.22) / 0.56) * Math.PI * 2) * 0.02;
          const wave1Dist = Math.abs(y - wave1Y) - 0.02;
          color = blend(color, light, smoothCoverage(wave1Dist, aa) * edgeFade);

          const wave2Y =
            0.715 +
            Math.sin(((x - 0.22) / 0.56) * Math.PI * 2 + Math.PI * 0.85) *
              0.018;
          const wave2Dist = Math.abs(y - wave2Y) - 0.017;
          color = blend(
            color,
            soft,
            smoothCoverage(wave2Dist, aa) * edgeFade * 0.9,
          );
        }
      } else if (destinationId === "serra") {
        // Warm sun disc behind two geometric mountain peaks.
        const sunDist = Math.hypot(x - 0.63, y - 0.34) - 0.1;
        color = blend(color, sun, smoothCoverage(sunDist, aa));

        // Back peak (right).
        const rightSlope = Math.abs(x - 0.58) / 0.22;
        const rightPeakTop = 0.42 + rightSlope * 0.31;
        const rightPeakDist = Math.max(
          y < 0.73 ? rightPeakTop - y : y - 0.73,
          Math.abs(x - 0.58) - 0.22,
        );
        if (y <= 0.73 + aa * 2) {
          color = blend(color, soft, smoothCoverage(rightPeakDist, aa) * 0.9);
        }

        // Front peak (left, crisp off-white).
        const leftSlope = Math.abs(x - 0.42) / 0.21;
        const leftPeakTop = 0.36 + leftSlope * 0.37;
        const leftPeakDist = Math.max(
          y < 0.73 ? leftPeakTop - y : y - 0.73,
          Math.abs(x - 0.42) - 0.21,
        );
        if (y <= 0.73 + aa * 2) {
          color = blend(color, light, smoothCoverage(leftPeakDist, aa));
        }

        // Ground baseline.
        const gdx = Math.abs(x - 0.5) - 0.29;
        const gdy = Math.abs(y - 0.73) - 0.016;
        const groundDist =
          Math.hypot(Math.max(gdx, 0), Math.max(gdy, 0)) +
          Math.min(Math.max(gdx, gdy), 0);
        color = blend(color, warm, smoothCoverage(groundDist, aa) * 0.95);
      } else {
        // Minimal generic emblem for future destinations.
        const sunDist = Math.hypot(x - 0.5, y - 0.44) - 0.16;
        color = blend(color, sun, smoothCoverage(sunDist, aa));
        const bdx = Math.abs(x - 0.5) - 0.24;
        const bdy = Math.abs(y - 0.68) - 0.024;
        const barDist =
          Math.hypot(Math.max(bdx, 0), Math.max(bdy, 0)) +
          Math.min(Math.max(bdx, bdy), 0);
        color = blend(color, light, smoothCoverage(barDist, aa));
      }

      raw[offset++] = Math.round(clamp01(color[0] / 255) * 255);
      raw[offset++] = Math.round(clamp01(color[1] / 255) * 255);
      raw[offset++] = Math.round(clamp01(color[2] / 255) * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB (opaque)
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace: none

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Write manifest.webmanifest and icons into a built web export directory. */
export function buildManifest(dist, options = {}) {
  if (!existsSync(join(dist, "index.html"))) {
    throw new Error(`no web export at ${dist} (run the export first)`);
  }
  const destinationId = resolveDestinationId(options);
  const manifest = createManifest(destinationId);
  const iconsDir = join(dist, "icons");
  mkdirSync(iconsDir, { recursive: true });
  writeFileSync(
    join(dist, "manifest.webmanifest"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  writeFileSync(
    join(iconsDir, "icon-192.png"),
    renderIconPng(destinationId, 192),
  );
  writeFileSync(
    join(iconsDir, "icon-512.png"),
    renderIconPng(destinationId, 512),
  );
  writeFileSync(
    join(iconsDir, "apple-touch-icon.png"),
    renderIconPng(destinationId, 180),
  );
  return { destinationId, manifest };
}

function parseCliArgs(argv) {
  let dist = resolve(join(here, "../../apps/app/dist"));
  let destinationId;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--destination") {
      destinationId = argv[++i];
      if (!destinationId) {
        throw new Error("--destination requires a destination id");
      }
    } else {
      dist = resolve(argv[i]);
    }
  }
  return { dist, destinationId };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const { dist, destinationId } = parseCliArgs(process.argv.slice(2));
    const result = buildManifest(dist, { destinationId });
    console.log(
      `manifest: OK, ${result.destinationId} (${result.manifest.name}, start ${result.manifest.start_url}, theme ${result.manifest.theme_color})`,
    );
  } catch (error) {
    console.error(`manifest: FAIL, ${error.message}`);
    process.exit(1);
  }
}
