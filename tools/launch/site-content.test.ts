// The content file as the site build reads it.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content";
import { destinations } from "../../packages/core/src";
import {
  copyPhotos,
  imageSize,
  MAX_PHOTO_BYTES,
  photoProblem,
  readContentFile,
  refuseMadeUp,
  siteContent,
  writeSiteContent,
} from "./site-content";

const scratch = mkdtempSync(join(tmpdir(), "launch-content-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const provenance = {
  source: "Associação de moradores",
  sourceUrl: "https://example.org/praias",
  checkedAt: "2026-12-20",
  license: "Used with permission",
};
const photo = {
  file: "cachoeira.jpg",
  width: 1600,
  height: 1200,
  alt: { "pt-BR": "A queda" },
  credit: "Nome de exemplo",
  license: "Used with permission",
  checkedAt: "2026-12-20",
  permissionOn: "2026-12-19",
};
const raw = {
  destination: "cotijuba",
  contact: { name: "Associação de exemplo", email: "guia@example.org" },
  places: [
    {
      slug: "cachoeira-de-teste",
      category: "waterfall",
      location: { lat: -1.24, lng: -48.55 },
      content: {
        "pt-BR": {
          name: "Cachoeira",
          summary: "Uma queda.",
          machineTranslated: false,
        },
      },
      photos: [photo],
      ...provenance,
    },
  ],
};
const parsed = parseCheckedContent(raw, "pt-BR");
if (!parsed.ok) throw new Error(parsed.error.message);
const content = parsed.value;

describe("siteContent", () => {
  it("is a destination the app's own loader accepts, with only its places", () => {
    const files = siteContent(content);
    const loaded = destinations.cotijuba.fixtureLoader.loadDestination({
      destination: files["destination.json"],
      categories: files["categories.json"],
      places: files["places.json"],
    });
    if (!loaded.ok) throw new Error(loaded.error.message);
    expect(loaded.value.categories.map((c) => c.id)).toEqual(["waterfall"]);
    expect(loaded.value.destination.contact).toEqual(raw.contact);
    expect(loaded.value.places).toHaveLength(1);
    expect(loaded.value.places[0]).toMatchObject({
      id: "cotijuba-cachoeira-de-teste",
      verifiedAt: "2026-12-20",
      source: provenance.source,
      photos: [{ file: "cachoeira.jpg" }],
    });
  });

  it("covers every file the app's bundle reads, so no fixture is left in it", () => {
    const profile = readFileSync(
      join(
        import.meta.dirname,
        "../../packages/fixtures/src/profiles/cotijuba.ts",
      ),
      "utf8",
    );
    const read = [...profile.matchAll(/cotijuba\/(\w+\.json)"/g)].map(
      (match) => match[1],
    );
    expect(read.length).toBeGreaterThan(0);
    expect(Object.keys(siteContent(content)).sort()).toEqual(read.sort());
  });

  it("keeps the record of the author's permission out of the site", () => {
    const dir = join(scratch, "content");
    writeSiteContent(content, dir);
    const places = readFileSync(join(dir, "cotijuba/places.json"), "utf8");
    expect(places).toContain("Nome de exemplo");
    expect(places).not.toContain("permissionOn");
  });
});

describe("copyPhotos", () => {
  const from = join(scratch, "photos");
  const to = join(scratch, "export");
  mkdirSync(from);

  it("names a photo that is missing", () => {
    expect(() => copyPhotos(content, from, to)).toThrow("cachoeira.jpg");
  });

  const jpeg = "\xff\xd8\xff\xe0..";

  it.each([
    ["EXIF", "Exif\0\0"],
    ["XMP", "http://ns.adobe.com/xap/1.0/\0"],
    ["IPTC", "Photoshop 3.0\0"],
    ["a PNG text profile", "Raw profile type exif"],
  ])(
    "refuses a photo with %s, which can say where it was taken",
    (_kind, mark) => {
      writeFileSync(join(from, photo.file), jpeg + mark, "latin1");
      expect(() => copyPhotos(content, from, to)).toThrow("camera data");
    },
  );

  it("refuses a file that isn't the kind of image its name says", () => {
    writeFileSync(join(from, photo.file), "\x89PNG\r\n\x1a\n", "latin1");
    expect(() => copyPhotos(content, from, to)).toThrow("isn't a .jpg image");
  });

  it("refuses a photo that is too heavy for a weak signal", () => {
    writeFileSync(
      join(from, photo.file),
      jpeg.padEnd(MAX_PHOTO_BYTES + 1),
      "latin1",
    );
    expect(() => copyPhotos(content, from, to)).toThrow("500 KB");
  });

  it("copies the photos the places name", () => {
    writeFileSync(join(from, photo.file), jpeg, "latin1");
    copyPhotos(content, from, to);
    expect(existsSync(join(to, "photos/cachoeira.jpg"))).toBe(true);
  });

  it("says what is wrong with a photo, and where it is, as it always did", () => {
    const file = join(from, photo.file);
    writeFileSync(file, "\x89PNG\r\n\x1a\n", "latin1");
    expect(() => copyPhotos(content, from, to)).toThrow(
      `the photo ${file} isn't a .jpg image`,
    );
    writeFileSync(file, jpeg + "Exif\0\0", "latin1");
    expect(() => copyPhotos(content, from, to)).toThrow(
      `the photo ${file} still holds camera data, which can say where and when it was taken: save a copy without it`,
    );
    writeFileSync(file, jpeg.padEnd(MAX_PHOTO_BYTES + 1), "latin1");
    expect(() => copyPhotos(content, from, to)).toThrow(
      `the photo ${file} has 501 KB: save a smaller copy, up to 500 KB`,
    );
  });
});

// The starts of images, as the files begin: only what says their size.
const bytes = (values: number[]) => Buffer.from(values);
/** A number as 2 or 4 bytes, the big end first ("be") or the little end first ("le"). */
function size(value: number, length: 2 | 4, end: "be" | "le"): Buffer {
  const at = Buffer.alloc(length);
  if (length === 2) {
    if (end === "be") at.writeUInt16BE(value);
    else at.writeUInt16LE(value);
  } else if (end === "be") at.writeUInt32BE(value);
  else at.writeUInt32LE(value);
  return at;
}
/** One part of a JPEG that says how long it is, as most of its parts do. */
const segment = (marker: number, ...data: Buffer[]) => {
  const held = Buffer.concat(data);
  return Buffer.concat([
    bytes([0xff, marker]),
    size(held.length + 2, 2, "be"),
    held,
  ]);
};
/** The start of a JPEG `width` by `height`: a JFIF part, and its frame header under `marker`. */
const jpegStart = (width: number, height: number, marker = 0xc0) =>
  Buffer.concat([
    bytes([0xff, 0xd8]),
    segment(0xe0, Buffer.from("JFIF\0", "latin1"), Buffer.alloc(9)),
    bytes([0xff, marker, 0, 17, 8]),
    size(height, 2, "be"),
    size(width, 2, "be"),
    Buffer.alloc(10),
  ]);
const pngStart = (width: number, height: number) =>
  Buffer.concat([
    bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    size(13, 4, "be"),
    Buffer.from("IHDR", "latin1"),
    size(width, 4, "be"),
    size(height, 4, "be"),
    bytes([8, 2, 0, 0, 0]),
    Buffer.alloc(4),
  ]);
/** One chunk of a WebP: its four letters, how much it holds, and that. */
const chunk = (type: string, ...data: Buffer[]) => {
  const held = Buffer.concat(data);
  return Buffer.concat([
    Buffer.from(type, "latin1"),
    size(held.length, 4, "le"),
    held,
  ]);
};
const webp = (...chunks: Buffer[]) => {
  const body = Buffer.concat([Buffer.from("WEBP", "latin1"), ...chunks]);
  return Buffer.concat([
    Buffer.from("RIFF", "latin1"),
    size(body.length, 4, "le"),
    body,
  ]);
};
/** A WebP `width` by `height` that keeps every colour. Each is written as one less. */
const webpLossless = (width: number, height: number) => {
  // After the 0x2f that says it is this kind: 14 bits of width, then 14 of height.
  const bits = Buffer.alloc(5);
  bits[0] = 0x2f;
  bits.writeUInt32LE((width - 1) | ((height - 1) << 14), 1);
  return webp(chunk("VP8L", bits, Buffer.alloc(2)));
};
/** A WebP `width` by `height` with a longer header, which says more than its picture. */
const webpExtended = (width: number, height: number) => {
  const less = (value: number) =>
    bytes([value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff]);
  return webp(
    chunk("VP8X", Buffer.alloc(4), less(width - 1), less(height - 1)),
    chunk("ICCP", Buffer.from("a made-up profile", "latin1")),
  );
};

describe("photoProblem", () => {
  // How a JPEG begins: the bytes that say so.
  const good = Buffer.from("\xff\xd8\xff\xe0..", "latin1");
  const png = Buffer.from("\x89PNG\r\n\x1a\n", "latin1");
  /** A file of `weight` bytes that begins like a JPEG. */
  const weighing = (weight: number) =>
    Buffer.concat([good, Buffer.alloc(weight - good.length)]);

  it("says nothing of a photo the site takes, up to its last allowed byte", () => {
    expect(photoProblem(photo.file, good)).toBeUndefined();
    expect(photoProblem(photo.file, weighing(MAX_PHOTO_BYTES))).toBeUndefined();
  });

  it.each([
    ["isn't a .jpg image", () => png, ""],
    [
      "still holds camera data, which can say where and when it was taken",
      () => Buffer.concat([good, Buffer.from("Exif\0\0", "latin1")]),
      "save a copy without it",
    ],
    [
      "has 501 KB",
      () => weighing(MAX_PHOTO_BYTES + 1),
      "save a smaller copy, up to 500 KB",
    ],
  ])('says of a photo that it "%s"', (wrong, image, fix) => {
    expect(photoProblem(photo.file, image())).toEqual({ wrong, fix });
  });

  it("judges each file by the kind its name says", () => {
    expect(photoProblem("praia.png", png)).toBeUndefined();
    expect(photoProblem("PRAIA.PNG", png)).toBeUndefined();
    expect(photoProblem("praia.webp", png)).toMatchObject({
      wrong: "isn't a .webp image",
    });
    // A name that says no kind of image at all.
    expect(photoProblem("praia.heic", png)).toMatchObject({
      wrong: "isn't a .heic image",
    });
  });
});

describe("imageSize", () => {
  const lossy = webp(
    chunk(
      "VP8 ",
      bytes([0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a]),
      size(300, 2, "le"),
      size(150, 2, "le"),
    ),
  );

  it("reads the width and height from the start of each kind of image", () => {
    expect(imageSize(jpegStart(640, 480))).toEqual({ width: 640, height: 480 });
    expect(imageSize(jpegStart(3000, 2000))).toEqual({
      width: 3000,
      height: 2000,
    });
    // A JPEG that loads in passes (SOF2), and one with fill bytes before its frame.
    expect(imageSize(jpegStart(101, 57, 0xc2))).toEqual({
      width: 101,
      height: 57,
    });
    expect(
      imageSize(
        Buffer.concat([
          bytes([0xff, 0xd8]),
          bytes([0xff, 0xff]),
          jpegStart(640, 480).subarray(2),
        ]),
      ),
    ).toEqual({ width: 640, height: 480 });
    expect(imageSize(pngStart(800, 600))).toEqual({ width: 800, height: 600 });
    expect(imageSize(lossy)).toEqual({ width: 300, height: 150 });
    expect(imageSize(webpLossless(1234, 777))).toEqual({
      width: 1234,
      height: 777,
    });
    expect(imageSize(webpExtended(1920, 1081))).toEqual({
      width: 1920,
      height: 1081,
    });
  });

  it("skips a JPEG part that holds what looks like a frame but isn't one", () => {
    // A Huffman table (C4) comes before the frame; its bytes are no size.
    const table = segment(
      0xc4,
      bytes([0, 17, 8, 0x01, 0xe0, 0x02, 0x80]),
      Buffer.alloc(4),
    );
    const start = jpegStart(640, 480);
    expect(
      imageSize(
        Buffer.concat([start.subarray(0, 2), table, start.subarray(2)]),
      ),
    ).toEqual({ width: 640, height: 480 });
  });

  it.each([
    ["a file too short to hold a size", () => bytes([0xff, 0xd8, 0xff])],
    [
      "a JPEG whose image data starts with no frame before it",
      // Its 20 first bytes are the image's start and the JFIF part. Then the data.
      () =>
        Buffer.concat([
          jpegStart(640, 480).subarray(0, 20),
          segment(0xda, Buffer.alloc(6)),
        ]),
    ],
    [
      "a JPEG with no frame header at all",
      () =>
        Buffer.concat([
          bytes([0xff, 0xd8]),
          segment(0xe0, Buffer.from("JFIF\0", "latin1"), Buffer.alloc(9)),
          Buffer.from("JPEG", "latin1"),
        ]),
    ],
    [
      "a PNG whose first part isn't its header",
      () =>
        Buffer.concat([
          bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
          size(13, 4, "be"),
          Buffer.from("tEXt", "latin1"),
          Buffer.alloc(13),
        ]),
    ],
    [
      "a WebP whose first part isn't a picture",
      () => webp(chunk("ICCP", Buffer.from("a made-up profile", "latin1"))),
    ],
    ["what isn't an image", () => Buffer.from("not an image")],
    [
      "a JPEG that ends before any frame",
      // The same 20 bytes, then the image's end.
      () =>
        Buffer.concat([
          jpegStart(640, 480).subarray(0, 20),
          bytes([0xff, 0xd9]),
        ]),
    ],
    // Cut short inside the bytes that say the size.
    [
      "a JPEG cut inside its frame header",
      () => jpegStart(640, 480).subarray(0, 28),
    ],
    ["a PNG cut inside its header", () => pngStart(800, 600).subarray(0, 23)],
    ["a WebP cut inside its frame header", () => lossy.subarray(0, 29)],
    // A size of zero is no size a browser can show.
    ["a JPEG that says it is 0 wide", () => jpegStart(0, 480)],
    ["a PNG that says it is 0 high", () => pngStart(640, 0)],
  ])("reads no size from %s", (_what, image) => {
    expect(imageSize(image())).toBeUndefined();
  });

  // The bytes that say the size are all there, but the part that declares them
  // isn't: the file ends inside it, so it was cut short.
  it.each([
    [
      "a JPEG cut inside its frame part, after its size",
      () => jpegStart(640, 480).subarray(0, 29),
    ],
    [
      "a JPEG cut one byte before the end of its frame part",
      () => jpegStart(640, 480).subarray(0, 38),
    ],
    [
      "a PNG cut after its size, inside its header part",
      () => pngStart(800, 600).subarray(0, 24),
    ],
    [
      "a PNG cut before the check sum of its header part",
      () => pngStart(800, 600).subarray(0, 29),
    ],
    [
      "a PNG cut one byte before the end of that check sum",
      () => pngStart(800, 600).subarray(0, 32),
    ],
    [
      "a WebP that keeps every colour, cut inside its header",
      () => webpLossless(1234, 777).subarray(0, 24),
    ],
    [
      "a WebP with a longer header, cut inside it",
      () => webpExtended(1920, 1081).subarray(0, 29),
    ],
  ])("reads no size from %s: its part isn't whole", (_what, image) => {
    expect(imageSize(image())).toBeUndefined();
  });

  it("reads no further than the file goes, whatever is cut off", () => {
    for (const image of [
      jpegStart(640, 480),
      pngStart(800, 600),
      lossy,
      webpLossless(1234, 777),
      webpExtended(1920, 1081),
    ]) {
      for (let end = 0; end < image.length; end++) {
        expect(() => imageSize(image.subarray(0, end))).not.toThrow();
      }
    }
  });
});

describe("refuseMadeUp", () => {
  it("finds a fixture anywhere in the site", () => {
    const dir = join(scratch, "site");
    mkdirSync(join(dir, "_expo"), { recursive: true });
    writeFileSync(join(dir, "index.html"), "home");
    refuseMadeUp(dir);
    writeFileSync(join(dir, "_expo/app.js"), '{id:"fx-cotijuba-001"}');
    expect(() => refuseMadeUp(dir)).toThrow("_expo/app.js");
  });
});

describe("readContentFile", () => {
  it("says what is wrong in the file, by name", () => {
    const path = join(scratch, "launch.json");
    writeFileSync(path, JSON.stringify({ ...raw, places: [] }));
    expect(() => readContentFile(path)).toThrow("places");
    writeFileSync(path, "{");
    expect(() => readContentFile(path)).toThrow("launch.json");
    writeFileSync(path, JSON.stringify(raw));
    expect(readContentFile(path)).toEqual(content);
  });
});

describe("what the fifth review of the extras found", () => {
  it("reads no size from a JPEG frame too short to hold one", () => {
    // Its length says 7, and the bytes after it would read as a size.
    const short = Buffer.concat([
      bytes([0xff, 0xd8, 0xff, 0xc0, 0, 7, 8, 0x01, 0xe0, 0x02, 0x80]),
      Buffer.alloc(8),
    ]);
    expect(imageSize(short)).toBeUndefined();
  });

  it("finds the camera data a PNG keeps as text", () => {
    const png = Buffer.concat([
      Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
      Buffer.from("tEXtexif:GPSLatitude\x0012/1", "latin1"),
    ]);
    expect(photoProblem("praia.png", png)).toMatchObject({
      fix: "save a copy without it",
    });
  });
});

describe("what the seventh review of the extras found", () => {
  /** A PNG with one part: how much it holds, its four letters, that and a check. */
  const pngWith = (type: string, held: string) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(held.length);
    return Buffer.concat([
      Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
      length,
      Buffer.from(type + held, "latin1"),
      Buffer.alloc(4),
    ]);
  };
  const named: typeof content = {
    ...content,
    places: content.places.map((row) => ({
      ...row,
      photos: [{ ...photo, file: "cachoeira.png" }],
    })),
  };

  it.each([
    ["tIME", "1234567"],
    ["zTXt", "Software\0\0x"],
  ])("refuses a PNG with a %s part in the site build too", (type, held) => {
    const from = join(scratch, "hidden");
    mkdirSync(from, { recursive: true });
    const image = pngWith(type, held);
    writeFileSync(join(from, "cachoeira.png"), image);
    expect(photoProblem("cachoeira.png", image)).toMatchObject({
      fix: "save a copy without it",
    });
    expect(() => copyPhotos(named, from, join(scratch, "out"))).toThrow(
      "camera data",
    );
  });
});

describe("what the eighth review of the extras found", () => {
  /** A JPEG with one comment part before its frame. */
  const commented = (comment: string) => {
    const start = jpegStart(640, 480);
    return Buffer.concat([
      start.subarray(0, 2),
      segment(0xfe, Buffer.from(comment, "latin1")),
      start.subarray(2),
    ]);
  };

  it.each([
    "Private waypoint: -1.23456, -48.76543",
    "Created with GIMP\nat -1.23456, -48.76543",
    `Lavc ${"9".repeat(100)}`,
    "Compressed by \x01",
  ])('refuses a JPEG with the comment "%s"', (comment) => {
    expect(photoProblem("praia.jpg", commented(comment))).toMatchObject({
      fix: "save a copy without it",
    });
  });

  it.each([
    "CREATOR: gd-jpeg v1.0 (using IJG JPEG v80), quality = 90",
    "Lavc60.31.102",
    "Compressed by jpeg-recompress",
    "Created with GIMP",
    "File written by Adobe Photoshop 4.0",
    "CREATOR: gd-jpeg v1.0 (using IJG JPEG v80), quality = 82\n",
  ])('takes a JPEG whose comment only names the software: "%s"', (comment) => {
    expect(photoProblem("praia.jpg", commented(comment))).toBeUndefined();
  });

  /** A "VP8 " frame 300 by 150, with this start code. */
  const frame = (code: number[]) =>
    chunk(
      "VP8 ",
      bytes([0x10, 0x02, 0x00, ...code]),
      size(300, 2, "le"),
      size(150, 2, "le"),
    );

  it('reads no size from a "VP8 " frame without its start code', () => {
    expect(imageSize(webp(frame([0, 0, 0])))).toBeUndefined();
  });

  it.each([
    ["a first chunk too short for the size", 9],
    ["a first chunk that runs past the file", 11],
  ])("reads no size from a WebP with %s", (_, held) => {
    const image = webp(frame([0x9d, 0x01, 0x2a]));
    image.writeUInt32LE(held, 16);
    expect(imageSize(image)).toBeUndefined();
  });
});
