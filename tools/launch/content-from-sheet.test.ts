// What pnpm launch:content writes and says, on a small spreadsheet built here.
// No run writes the real tools/launch/content/launch.json: each one that
// writes a file names its own --out, outside the repository. Each test has a
// folder of its own there, so each passes alone.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it, vi } from "vitest";

import { repoRoot } from "./worker-config";

const scratch = mkdtempSync(join(tmpdir(), "launch-sheet-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
/**
 * Each run of the command is a Node process, and a test makes up to four. On
 * a loaded machine that is past the 20 s default.
 */
vi.setConfig({ testTimeout: 120_000 });
/** The path, under the scratch folder, of a file a test has the command write. */
const out = (path: string) => join(scratch, path);

/** A small zip archive of stored files. */
function zip(files: [string, string][]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text);
    const fileName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(fileName.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, fileName, data);
    directory.push(entry, fileName);
    offset += 30 + fileName.length + data.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** One row: text cells, tick cells where the value is true or false, and then `stored`. */
function row(
  number: number,
  cells: Record<string, string | boolean>,
  stored = "",
): string {
  const each = Object.entries(cells)
    .map(([letter, value]) =>
      typeof value === "boolean"
        ? `<c r="${letter}${number}" t="b"><v>${value ? 1 : 0}</v></c>`
        : `<c r="${letter}${number}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`,
    )
    .join("");
  return `<row r="${number}">${each}${stored}</row>`;
}

/** A cell that holds a number, as a sheet stores it: `text` is what sits between <v> and </v>. */
const number = (at: string, text: string) => `<c r="${at}"><v>${text}</v></c>`;

/** Each heading under its column letter. They're written between "|" to stay short. */
const letters = (headings: string) =>
  Object.fromEntries(
    headings
      .split("|")
      .map((heading, n) => [String.fromCharCode(65 + n), heading]),
  );

/**
 * A spreadsheet from its tabs: each is a list of rows, with its row 1 of
 * headings. `properties` are what <workbook> says of itself, before its tabs.
 */
function spreadsheet(tabs: Record<string, string[]>, properties = ""): Buffer {
  const names = Object.keys(tabs);
  return zip([
    [
      "xl/workbook.xml",
      `<workbook>${properties}<sheets>${names.map((name, n) => `<sheet name="${escape(name)}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join("")}</sheets></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<Relationships>${names.map((_, n) => `<Relationship Id="rId${n + 1}" Target="worksheets/sheet${n + 1}.xml"/>`).join("")}</Relationships>`,
    ],
    ...names.map(
      (name, n) =>
        [
          `xl/worksheets/sheet${n + 1}.xml`,
          `<worksheet><sheetData>${tabs[name].join("")}</sheetData></worksheet>`,
        ] as [string, string],
    ),
  ]);
}

const START = (name: string, email: string) => [
  row(5, { A: "Name, a role or organization", B: name }),
  row(6, { A: "Email", B: email }),
];
const START_FULL = START("Associação de exemplo", "guia@example.org");
const CONTACT = { name: "Associação de exemplo", email: "guia@example.org" };

/** The Places tab: a Ready place, a draft and, with `extra`, cells changed on the Ready one. */
const places = (extra: Record<string, string> = {}) => [
  row(
    1,
    letters(
      "Name|Status|Type|Description|Location|Who confirmed it|Page or map link|Checked on|What's there|How to get there|Notes",
    ),
  ),
  row(2, { A: "Say what the place is called" }),
  row(4, {
    A: "Praia de exemplo",
    B: "Ready",
    C: "beach",
    D: "Uma praia de exemplo.",
    E: "-1.24, -48.55",
    F: "Associação de exemplo",
    G: "https://example.org/lugares",
    H: "2026-12-20",
    I: "Bar e sombra",
    ...extra,
  }),
  row(5, { A: "Mirante de exemplo", B: "Draft" }),
];
const OTHER_TABS = {
  Boats: [
    row(
      1,
      letters(
        "From|Status|To|Operator|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Departure times|Valid from|Valid until|Exceptions|Who confirmed it|Page or map link|Checked on",
      ),
    ),
  ],
  "Moto-taxi": [
    row(
      1,
      letters(
        "Driver's name|Status|Vehicle|Phone|WhatsApp|Said yes|Asked on|Days and hours|Where they go|Starting price|How to pay",
      ),
    ),
  ],
  Photos: [
    row(1, letters("Place|Status|No recognizable person|Permission on")),
  ],
};

/** Run the command the way pnpm does, with the scratch folder as the owner's. */
function run(args: string[], imports: string[] = []) {
  const done = spawnSync(
    process.execPath,
    [
      "--import",
      "./tools/d1-parity/ts-resolve.mjs",
      ...imports.flatMap((file) => ["--import", file]),
      "tools/launch/content-from-sheet.ts",
      ...args,
    ],
    {
      cwd: repoRoot,
      env: { ...process.env, INIT_CWD: scratch },
      encoding: "utf8",
    },
  );
  return { code: done.status, said: done.stdout + done.stderr };
}

/** The owner's spreadsheet in the scratch folder. `whatsThere` changes its Ready place. */
function planilha(whatsThere = "Bar e sombra"): string {
  const path = join(scratch, "planilha.xlsx");
  writeFileSync(
    path,
    spreadsheet({
      Start: START_FULL,
      Places: places({ I: whatsThere }),
      ...OTHER_TABS,
    }),
  );
  return path;
}

/** A file the command wrote, by its path from the scratch folder, as JSON. */
const written = (path: string) => JSON.parse(readFileSync(out(path), "utf8"));

/** The files the command kept beside the launch.json of a folder of the scratch one. */
const kept = (folder: string) =>
  readdirSync(out(folder)).filter((name) => /^launch-.*\.json$/.test(name));

describe("pnpm launch:content with an .xlsx file", () => {
  it("writes the content file, making its folder, and says what to run next", () => {
    const { code, said } = run([planilha(), "--out", "out/launch.json"]);
    expect(code).toBe(0);
    expect(said).toContain(
      "Wrote out/launch.json: 1 place, 0 boats, 0 moto-taxis and 0 photos.",
    );
    expect(said).toContain(
      "Left out:\n- Places row 5, Mirante de exemplo: Draft",
    );
    expect(said).toContain(
      'Look at these:\n- Places row 4, Praia de exemplo: "What\'s there" is read as: drinks, shade. The cell says: Bar e sombra',
    );
    expect(said).toContain("pnpm launch:local --content out/launch.json");
    expect(said).not.toContain("    at ");
    const file = written("out/launch.json");
    expect(file).toMatchObject({
      destination: "cotijuba",
      contact: CONTACT,
    });
    expect(file.places[0]).toMatchObject({
      slug: "praia-de-exemplo",
      offers: ["drinks", "shade"],
    });
  });

  it.each([
    ["com espaço", "'com espaço/launch.json'"],
    ["d'agua", "'d'\\''agua/launch.json'"],
    ["comum", "comum/launch.json"],
  ])(
    "quotes the path it suggests when a character of it needs it: %s",
    (folder, path) => {
      const { code, said } = run([
        planilha(),
        "--out",
        `${folder}/launch.json`,
      ]);
      expect(code).toBe(0);
      expect(said).toContain(`    pnpm launch:local --content ${path}\n`);
    },
  );

  it("keeps the file that was there when the new one differs, and says so", () => {
    const file = planilha();
    expect(run([file, "--out", "kept/launch.json"]).code).toBe(0);
    const first = readFileSync(out("kept/launch.json"), "utf8");
    // The same spreadsheet again: the file is already the same, so nothing is kept.
    expect(run([file, "--out", "kept/launch.json"]).said).not.toContain(
      "is kept as",
    );
    expect(kept("kept")).toEqual([]);

    const other = join(scratch, "outra.xlsx");
    writeFileSync(
      other,
      spreadsheet({
        Start: START_FULL,
        Places: places({ I: "Sombra" }),
        ...OTHER_TABS,
      }),
    );
    const { code, said } = run([other, "--out", "kept/launch.json"]);
    expect(code).toBe(0);
    const [name] = kept("kept");
    expect(name).toMatch(
      /^launch-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}[\d.-]*Z\.json$/,
    );
    expect(said).toContain(`The file that was there is kept as kept/${name}`);
    expect(readFileSync(out(`kept/${name}`), "utf8")).toBe(first);
    expect(written("kept/launch.json").places[0].offers).toEqual(["shade"]);
    // A third run writes the same again.
    run([other, "--out", "kept/launch.json"]);
    expect(kept("kept")).toEqual([name]);
  });

  it("never replaces an earlier backup, also from two runs in one millisecond", () => {
    // A stand-in for the clock: every run thinks it is the same millisecond.
    const clock = join(scratch, "clock.mjs");
    writeFileSync(
      clock,
      `const Real = Date;
const at = new Real("2026-12-31T12:00:00.000Z").getTime();
globalThis.Date = class extends Real {
  constructor(...args) {
    super(...(args.length > 0 ? args : [at]));
  }
  static now() {
    return at;
  }
};`,
    );
    const runs = ["Bar e sombra", "Sombra", "Banheiro"].map((whatsThere) =>
      run([planilha(whatsThere), "--out", "congelado/launch.json"], [clock]),
    );
    expect(runs.map((done) => done.code)).toEqual([0, 0, 0]);
    // The second backup takes a number, because its time is already taken.
    expect(runs[1]?.said).toContain(
      "The file that was there is kept as congelado/launch-2026-12-31T12-00-00.000Z.json",
    );
    expect(runs[2]?.said).toContain(
      "The file that was there is kept as congelado/launch-2026-12-31T12-00-00.000Z-2.json",
    );
    // Each of the three files holds what its own run wrote.
    const offers = (name: string) =>
      written(`congelado/${name}`).places[0].offers.join();
    expect(readdirSync(out("congelado")).map(offers).sort()).toEqual([
      "drinks,shade",
      "shade",
      "toilets",
    ]);
  });

  it("refuses the file, one line for each problem, until they are fixed", () => {
    const reserved = join(scratch, "nome-reservado.xlsx");
    writeFileSync(
      reserved,
      spreadsheet({
        Start: START("", ""),
        // A place may not be called what the database calls the drivers.
        Places: places({ A: "Moto-taxi" }),
        ...OTHER_TABS,
      }),
    );
    const { code, said } = run([reserved, "--out", "recusa/launch.json"]);
    expect(code).toBe(1);
    expect(said).toContain("A launch refuses this file until this is fixed:");
    expect(said).toMatch(/fixed:\n(- [^\n]+\n)+$/);
    expect(said).toContain(
      '\n- places.0.slug: "moto-taxi" is the database\'s own name for the drivers\n',
    );
    expect(said).toContain(
      "\n- fill in the name and the email on the Start tab\n",
    );
    expect(said).not.toContain("launch:local");
    // The file is written all the same: the record of what the spreadsheet holds.
    expect(written("recusa/launch.json")).not.toHaveProperty("contact");
  });

  it("leaves out a place without who confirmed it, and names the row", () => {
    const file = join(scratch, "sem-fonte.xlsx");
    writeFileSync(
      file,
      spreadsheet({
        Start: START_FULL,
        Places: places({ F: "" }),
        ...OTHER_TABS,
      }),
    );
    const { code, said } = run([file, "--out", "sem-fonte/launch.json"]);
    expect(code).toBe(1);
    expect(said).toContain(
      'Left out:\n- Places row 4, Praia de exemplo: "Who confirmed it" is empty\n',
    );
    expect(said).toContain(
      "Wrote sem-fonte/launch.json: 0 places, 0 boats, 0 moto-taxis and 0 photos.",
    );
  });

  it("reads a tick and a phone number that the sheet stores as numbers", () => {
    // No real line has this number: none starts with 0 after its area code.
    const file = join(scratch, "numeros.xlsx");
    const [headings] = OTHER_TABS["Moto-taxi"] ?? [];
    writeFileSync(
      file,
      spreadsheet({
        Start: START_FULL,
        Places: places(),
        Boats: OTHER_TABS.Boats,
        "Moto-taxi": [
          headings ?? "",
          row(
            4,
            {
              A: "Condutor de exemplo",
              B: "Ready",
              C: "Moto",
              G: "2026-12-18",
            },
            number("D4", "5591000000001.0") +
              number("E4", "1.0") +
              number("F4", "1"),
          ),
        ],
        Photos: OTHER_TABS.Photos,
      }),
    );
    const { code, said } = run([file, "--out", "numeros/launch.json"]);
    expect(code).toBe(0);
    expect(said).toContain(
      "Wrote numeros/launch.json: 1 place, 0 boats, 1 moto-taxi and 0 photos.",
    );
    expect(written("numeros/launch.json").services[0]).toMatchObject({
      phone: "+5591000000001",
      whatsapp: true,
    });
  });

  it("says one line, and no stack, when it can't read the spreadsheet", () => {
    const file = out("ilegivel/x.json");
    const page = join(scratch, "pagina.html");
    writeFileSync(page, "<html>Sign in to see the file</html>");
    const html = run([page, "--out", "ilegivel/x.json"]);
    expect(html.code).toBe(1);
    expect(html.said.trim()).toBe(
      `${page} isn't an .xlsx file. In Google Sheets, use File > Download > Microsoft Excel (.xlsx).`,
    );
    expect(existsSync(file)).toBe(false);
    const missing = run([
      join(scratch, "nada.xlsx"),
      "--out",
      "ilegivel/x.json",
    ]);
    expect(missing.code).toBe(1);
    expect(missing.said.trim()).toBe(
      `there's no file at ${join(scratch, "nada.xlsx")}`,
    );
    expect(existsSync(file)).toBe(false);
  });

  it("says in one line when the spreadsheet counts its dates from 1904", () => {
    const file = join(scratch, "1904.xlsx");
    writeFileSync(
      file,
      spreadsheet(
        { Start: START_FULL, Places: places(), ...OTHER_TABS },
        '<workbookPr date1904="1"/>',
      ),
    );
    const { code, said } = run([file, "--out", "1904/launch.json"]);
    expect(code).toBe(1);
    expect(said.trim()).toBe(
      "this isn't a spreadsheet this command can read: its dates are counted from 1904. Save it with the 1900 date system",
    );
    expect(existsSync(out("1904/launch.json"))).toBe(false);
  });

  it("names a missing tab, and the use of the command, in one line", () => {
    const file = out("sem-barcos/x.json");
    const noBoats = join(scratch, "sem-barcos.xlsx");
    writeFileSync(
      noBoats,
      spreadsheet({ Start: START_FULL, Places: places() }),
    );
    const tab = run([noBoats, "--out", "sem-barcos/x.json"]);
    expect(tab.code).toBe(1);
    expect(tab.said.trim()).toBe("the spreadsheet has no Boats tab");
    expect(existsSync(file)).toBe(false);

    // No run of this file names no --out: the default is the owner's own
    // tools/launch/content/launch.json, which a test must never touch.
    const nothing = run([]);
    expect(nothing.code).toBe(1);
    expect(nothing.said.trim()).toBe(
      "Use: pnpm launch:content <spreadsheet link or .xlsx file> [--out <file>]",
    );
    expect(existsSync(file)).toBe(false);
  });

  // A tiny whole JPEG that says it is 640 by 480.
  const beach = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]),
    Buffer.from("JFIF\0", "latin1"),
    Buffer.alloc(9),
    Buffer.from([0xff, 0xc0, 0, 17, 8, 0x01, 0xe0, 0x02, 0x80]),
    Buffer.alloc(10),
    // The scan, one byte of picture and the end of the image.
    Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0, 0xff, 0xd9]),
  ]);
  /**
   * A spreadsheet whose Photos tab has one Ready photo of the place. `tabs`
   * replace or add to the others, and `without` names the ones left out.
   */
  function withPhoto(
    tabs: Record<string, string[]> = {},
    without: string[] = [],
  ): string {
    const all: Record<string, string[]> = {
      Start: START_FULL,
      Places: places(),
      ...OTHER_TABS,
      Photos: [
        row(
          1,
          letters(
            "Place|Status|File name|What it shows|Author's credit|Permission on|No recognizable person",
          ),
        ),
        row(4, {
          A: "Praia de exemplo",
          B: "Ready",
          C: "praia-de-exemplo.jpg",
          D: "A praia",
          E: "Fotógrafa de exemplo",
          F: "2026-12-19",
          G: "1",
        }),
      ],
      ...tabs,
    };
    for (const name of without) delete all[name];
    const path = join(scratch, "com-foto.xlsx");
    writeFileSync(path, spreadsheet(all));
    return path;
  }

  it("copies each photo into the photos folder under its clean name, and counts the photos", () => {
    mkdirSync(out("fotos/photos"), { recursive: true });
    writeFileSync(out("fotos/photos/praia-de-exemplo.jpg"), beach);
    const first = run([withPhoto(), "--out", "fotos/launch.json"]);
    expect(first.code).toBe(0);
    expect(first.said).toContain(
      "Wrote fotos/launch.json: 1 place, 0 boats, 0 moto-taxis and 1 photo.",
    );
    expect(written("fotos/launch.json").places[0].photos).toEqual([
      {
        file: "praia-de-exemplo-1.jpg",
        width: 640,
        height: 480,
        alt: { "pt-BR": "A praia" },
        credit: "Fotógrafa de exemplo",
        license: "Direitos reservados",
        checkedAt: "2026-12-19",
        permissionOn: "2026-12-19",
      },
    ]);
    // The owner's file is still there, copied and never moved.
    const files = ["praia-de-exemplo-1.jpg", "praia-de-exemplo.jpg"];
    expect(readdirSync(out("fotos/photos")).sort()).toEqual(files);
    expect(
      readFileSync(out("fotos/photos/praia-de-exemplo-1.jpg")).equals(beach),
    ).toBe(true);
    // With nothing changed, the file is the same and nothing new is copied.
    const again = run([withPhoto(), "--out", "fotos/launch.json"]);
    expect(again.said).toContain(
      "Wrote fotos/launch.json: 1 place, 0 boats, 0 moto-taxis and 1 photo.",
    );
    expect(readdirSync(out("fotos/photos")).sort()).toEqual(files);
  });

  it("leaves out a photo whose file isn't in the photos folder, naming the row", () => {
    const { code, said } = run([withPhoto(), "--out", "sem-foto/launch.json"]);
    expect(code).toBe(0);
    expect(said).toContain(
      "Wrote sem-foto/launch.json: 1 place, 0 boats, 0 moto-taxis and 0 photos.",
    );
    // After the draft place, which is left out too.
    expect(said).toContain(
      '- Places row 5, Mirante de exemplo: Draft\n- Photos row 4, Praia de exemplo: there\'s no file named "praia-de-exemplo.jpg" in the folder photos beside the content file, so the photo stays out. Put it there\n',
    );
    expect(written("sem-foto/launch.json").places[0]).not.toHaveProperty(
      "photos",
    );
    // No folder is made for photos that aren't used.
    expect(existsSync(out("sem-foto/photos"))).toBe(false);
  });

  it("copies no photo when it fails before it writes the content file", () => {
    mkdirSync(out("sem-aba/photos"), { recursive: true });
    writeFileSync(out("sem-aba/photos/praia-de-exemplo.jpg"), beach);
    // The spreadsheet has no Boats tab, so the command stops before it writes.
    const { code, said } = run([
      withPhoto({}, ["Boats"]),
      "--out",
      "sem-aba/launch.json",
    ]);
    expect(code).toBe(1);
    expect(said.trim()).toBe("the spreadsheet has no Boats tab");
    expect(readdirSync(out("sem-aba/photos"))).toEqual([
      "praia-de-exemplo.jpg",
    ]);
    expect(existsSync(out("sem-aba/launch.json"))).toBe(false);
  });

  it("copies the photos of a file a launch refuses, because the file names them", () => {
    // The Start tab is empty: the file is written, and the launch refuses it.
    mkdirSync(out("recusa-foto/photos"), { recursive: true });
    writeFileSync(out("recusa-foto/photos/praia-de-exemplo.jpg"), beach);
    const { code, said } = run([
      withPhoto({ Start: START("", "") }),
      "--out",
      "recusa-foto/launch.json",
    ]);
    expect(code).toBe(1);
    expect(said).toContain(
      "Wrote recusa-foto/launch.json: 1 place, 0 boats, 0 moto-taxis and 1 photo.",
    );
    expect(said).toContain("A launch refuses this file until this is fixed:");
    expect(readdirSync(out("recusa-foto/photos")).sort()).toEqual([
      "praia-de-exemplo-1.jpg",
      "praia-de-exemplo.jpg",
    ]);
  });

  /** A Photos tab with one Ready photo, from the file with this name. */
  const photoNamed = (name: string) => ({
    Photos: [
      row(
        1,
        letters(
          "Place|Status|File name|What it shows|Author's credit|Permission on|No recognizable person",
        ),
      ),
      row(4, {
        A: "Praia de exemplo",
        B: "Ready",
        C: name,
        D: "A praia",
        E: "Fotógrafa de exemplo",
        F: "2026-12-19",
        G: "1",
      }),
    ],
  });

  it("takes a file name too long for any file as a file that isn't there", () => {
    const name = `${"a".repeat(300)}.jpg`;
    // With no folder, the system stops at the folder, before it sees the name.
    mkdirSync(out("longo/photos"), { recursive: true });
    const { code, said } = run([
      withPhoto(photoNamed(name)),
      "--out",
      "longo/launch.json",
    ]);
    expect(code).toBe(0);
    expect(said).toContain(`there's no file named "${name}" in the folder`);
    expect(written("longo/launch.json").places[0]).not.toHaveProperty("photos");
  });

  it("reads no photo through a link that leads out of the folder", () => {
    mkdirSync(out("atalho/photos"), { recursive: true });
    writeFileSync(out("atalho/fora.jpg"), beach);
    symlinkSync(
      out("atalho/fora.jpg"),
      out("atalho/photos/praia-de-exemplo.jpg"),
    );
    const { code, said } = run([withPhoto(), "--out", "atalho/launch.json"]);
    expect(code).toBe(0);
    expect(said).toContain(
      '- Photos row 4, Praia de exemplo: "praia-de-exemplo.jpg" in the folder photos is a link or a folder, not a file, so the photo stays out. Put a copy of the photo there',
    );
    expect(written("atalho/launch.json").places[0]).not.toHaveProperty(
      "photos",
    );
    expect(readdirSync(out("atalho/photos"))).toEqual(["praia-de-exemplo.jpg"]);
  });

  it("stops before reading or writing when the folder photos is a link", () => {
    mkdirSync(out("pasta-atalho"), { recursive: true });
    mkdirSync(out("alheia"), { recursive: true });
    writeFileSync(out("alheia/praia-de-exemplo.jpg"), beach);
    symlinkSync(out("alheia"), out("pasta-atalho/photos"));
    // With no spreadsheet there, the command would say so if it read first.
    const { code, said } = run([
      "nenhuma.xlsx",
      "--out",
      "pasta-atalho/launch.json",
    ]);
    expect(code).toBe(1);
    expect(said.trim()).toBe(
      "pasta-atalho/photos is a link to another place. Replace it with a real folder that holds the photos, and run the command again",
    );
    expect(existsSync(out("pasta-atalho/launch.json"))).toBe(false);
    expect(readdirSync(out("alheia"))).toEqual(["praia-de-exemplo.jpg"]);
  });

  it("takes the next number when a link holds the clean name", () => {
    mkdirSync(out("ocupado/photos"), { recursive: true });
    writeFileSync(out("ocupado/photos/praia-de-exemplo.jpg"), beach);
    symlinkSync(
      out("ocupado/nada.jpg"),
      out("ocupado/photos/praia-de-exemplo-1.jpg"),
    );
    const { code } = run([withPhoto(), "--out", "ocupado/launch.json"]);
    expect(code).toBe(0);
    expect(written("ocupado/launch.json").places[0].photos).toMatchObject([
      { file: "praia-de-exemplo-2.jpg" },
    ]);
  });

  /**
   * A stand-in for what happens to files while the command runs, in a file it
   * loads first. `change` replaces functions of node:fs; the command, loaded
   * after, gets them in place of the real ones.
   */
  const fileSystem = (change: string) => {
    const path = join(scratch, "arquivos.mjs");
    writeFileSync(
      path,
      `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const real = { ...fs };
${change}
syncBuiltinESMExports();`,
    );
    return path;
  };
  /** For a stand-in: `denied` fails a call as the system does for a file this user may not touch. */
  const DENIED = `
    const denied = (call, path) => {
      throw Object.assign(
        new Error("EACCES: permission denied, " + call + " '" + path + "'"),
        { code: "EACCES" },
      );
    };`;

  it("writes the photo it checked, not what its file holds by the time it is copied", () => {
    mkdirSync(out("trocado/photos"), { recursive: true });
    writeFileSync(out("trocado/photos/praia-de-exemplo.jpg"), beach);
    // Right after the command reads the photo, another program saves over its file.
    const savedOver = fileSystem(`
      let once = false;
      fs.readFileSync = (path, options) => {
        const got = real.readFileSync(path, options);
        if (!once && String(path).endsWith("/photos/praia-de-exemplo.jpg")) {
          once = true;
          real.writeFileSync(path, "saved over while the command ran");
        }
        return got;
      };`);
    const { code } = run(
      [withPhoto(), "--out", "trocado/launch.json"],
      [savedOver],
    );
    expect(code).toBe(0);
    expect(
      readFileSync(out("trocado/photos/praia-de-exemplo-1.jpg")).equals(beach),
    ).toBe(true);
  });

  it("reads no photo through a link put there after it looked", () => {
    mkdirSync(out("depois/photos"), { recursive: true });
    writeFileSync(out("depois/photos/praia-de-exemplo.jpg"), beach);
    writeFileSync(out("depois/fora.jpg"), beach);
    // Between the command's look at the photo and its reading, whichever way
    // it does them, a link out of the folder takes the file's place.
    const linked = fileSystem(`
      const photo = (path) => String(path).endsWith("/photos/praia-de-exemplo.jpg");
      let once = false;
      const swap = (path) => {
        if (once) return;
        once = true;
        real.unlinkSync(path);
        real.symlinkSync(${JSON.stringify(out("depois/fora.jpg"))}, path);
      };
      fs.lstatSync = (path, ...rest) => {
        const got = real.lstatSync(path, ...rest);
        if (photo(path)) swap(path);
        return got;
      };
      fs.openSync = (path, ...rest) => {
        if (photo(path)) swap(path);
        return real.openSync(path, ...rest);
      };`);
    const { code, said } = run(
      [withPhoto(), "--out", "depois/launch.json"],
      [linked],
    );
    expect(code).toBe(0);
    expect(said).toContain("is a link or a folder, not a file");
    expect(written("depois/launch.json").places[0]).not.toHaveProperty(
      "photos",
    );
  });

  /** What the content file of an earlier run says: no photo yet. */
  const EARLIER = JSON.stringify({
    destination: "cotijuba",
    places: [],
    boats: [],
    services: [],
  });

  /**
   * Run the command over a photo that can't be written into the folder
   * photos, with `change` as what goes wrong with the files while it runs. It
   * stops before it touches the content file: the one an earlier run wrote is
   * still there, kept nothing beside it, and the command failed.
   */
  function stopsBeforeWriting(folder: string, change: string) {
    mkdirSync(out(`parado-${folder}/photos`), { recursive: true });
    writeFileSync(out(`parado-${folder}/photos/praia-de-exemplo.jpg`), beach);
    writeFileSync(out(`parado-${folder}/launch.json`), EARLIER);
    const done = run(
      [withPhoto(), "--out", `parado-${folder}/launch.json`],
      [fileSystem(change)],
    );
    expect(done.code).toBe(1);
    expect(readFileSync(out(`parado-${folder}/launch.json`), "utf8")).toBe(
      EARLIER,
    );
    expect(kept(`parado-${folder}`)).toEqual([]);
    return done;
  }

  it("stops with one line, and leaves the content file as it was, when the folder photos can't be written to", () => {
    const { said } = stopsBeforeWriting(
      "negado",
      // Either way the command writes a photo there is refused.
      `${DENIED}
      const inPhotos = (path) => String(path).includes("/photos/");
      fs.writeFileSync = (path, ...rest) =>
        inPhotos(path)
          ? denied("open", path)
          : real.writeFileSync(path, ...rest);
      fs.copyFileSync = (from, to, ...rest) =>
        inPhotos(to) ? denied("open", to) : real.copyFileSync(from, to, ...rest);`,
    );
    expect(said.trim()).toBe(
      "the photo parado-negado/photos/praia-de-exemplo-1.jpg couldn't be written (EACCES). The content file is left as it was: fix that and run the command again",
    );
    expect(readdirSync(out("parado-negado/photos"))).toEqual([
      "praia-de-exemplo.jpg",
    ]);
  });

  it("never writes over a file that takes the clean name while it runs, and leaves the content file as it was", () => {
    // No file has the clean name when the command looks, and one does as it writes.
    const { said } = stopsBeforeWriting(
      "ocupado",
      `
      fs.openSync = (path, ...rest) => {
        try {
          return real.openSync(path, ...rest);
        } catch (error) {
          if (String(path).endsWith("/praia-de-exemplo-1.jpg")) {
            real.writeFileSync(path, "written while this command ran");
          }
          throw error;
        }
      };`,
    );
    expect(said.trim()).toBe(
      "parado-ocupado/photos/praia-de-exemplo-1.jpg was written while this command ran. Run the command again",
    );
    // The file is still the one the other program wrote.
    expect(
      readFileSync(out("parado-ocupado/photos/praia-de-exemplo-1.jpg"), "utf8"),
    ).toBe("written while this command ran");
  });

  it.each([
    // The command opens a photo and then reads what it opened; either can be refused.
    [
      "look up",
      `
      fs.openSync = (path, ...rest) => {
        if (String(path).includes("/photos/")) denied("open", path);
        return real.openSync(path, ...rest);
      };`,
    ],
    [
      "read",
      // Only a photo is read through what was opened, by its number.
      `
      fs.readFileSync = (path, options) => {
        if (typeof path !== "number") return real.readFileSync(path, options);
        denied("read", path);
      };`,
    ],
  ])(
    "leaves out a photo whose file the command may not %s, and never shows the file's name",
    (_, change) => {
      mkdirSync(out("fechado/photos"), { recursive: true });
      // The name a phone gives its files holds a number.
      writeFileSync(out("fechado/photos/IMG_20261220_101010.jpg"), beach);
      const { code, said } = run(
        [
          withPhoto(photoNamed("IMG_20261220_101010.jpg")),
          "--out",
          "fechado/launch.json",
        ],
        // The stand-in fails as the system does for a file this user may not touch.
        [fileSystem(`${DENIED}${change}`)],
      );
      expect(said).toContain(
        '- Photos row 4, Praia de exemplo: the file its "File name" names can\'t be opened, so the photo stays out. Check that this computer can read the file\n',
      );
      expect(said).not.toMatch(/20261220|101010|    at /);
      expect(code).toBe(0);
      expect(written("fechado/launch.json").places[0]).not.toHaveProperty(
        "photos",
      );
    },
  );
});

describe("pnpm launch:content with a Google Sheets link", () => {
  // No real spreadsheet has this id.
  const LINK =
    "https://docs.google.com/spreadsheets/d/1PlanilhaDeExemplo0000000000/edit?gid=0#gid=0";

  /** Run the command with Google's answer replaced by a stand-in. */
  function google(
    answer: { status?: number; body: string },
    path = "google/launch.json",
  ) {
    const standIn = join(scratch, "google.mjs");
    const body = Buffer.from(answer.body).toString("base64");
    writeFileSync(
      standIn,
      `globalThis.fetch = async (url) => {
  console.log("fetched " + url);
  return new Response(Buffer.from("${body}", "base64"), { status: ${answer.status ?? 200} });
};`,
    );
    return run([LINK, "--out", path], [standIn]);
  }

  it("downloads the sheet as .xlsx and writes the file", () => {
    const { code, said } = google({ body: readFileSync(planilha()) });
    expect(code).toBe(0);
    expect(said).toContain(
      "fetched https://docs.google.com/spreadsheets/d/1PlanilhaDeExemplo0000000000/export?format=xlsx",
    );
    expect(said).toContain(
      "Wrote google/launch.json: 1 place, 0 boats, 0 moto-taxis and 0 photos.",
    );
    expect(written("google/launch.json").places[0].offers).toEqual([
      "drinks",
      "shade",
    ]);
  });

  it("says when Google sends a sign-in page or refuses instead", () => {
    const refusal =
      "Google didn't send the spreadsheet. Let anyone with the link view it, or download it as .xlsx and give that file.";
    const refused = (answer: Parameters<typeof google>[number]) => {
      const { code, said } = google(answer);
      expect(code).toBe(1);
      // One line of its own, after the stand-in's own line.
      expect(said.trim().split("\n")).toEqual([
        said.split("\n")[0],
        "",
        refusal,
      ]);
    };
    // A good answer writes the file that the refusals must leave as it is.
    expect(google({ body: readFileSync(planilha()) }).code).toBe(0);
    const good = readFileSync(out("google/launch.json"), "utf8");
    refused({ body: "<html>Sign in</html>" });
    expect(readFileSync(out("google/launch.json"), "utf8")).toBe(good);
    refused({ status: 403, body: "no" });
    expect(readFileSync(out("google/launch.json"), "utf8")).toBe(good);
    // Where no file is yet, a refusal makes none.
    expect(
      google({ body: "<html>Sign in</html>" }, "google/nada/launch.json").code,
    ).toBe(1);
    expect(existsSync(out("google/nada/launch.json"))).toBe(false);
  });

  it("says when the link isn't a Google Sheets link", () => {
    const { code, said } = run([
      "https://example.org/planilha",
      "--out",
      "nao-e-link/x.json",
    ]);
    expect(code).toBe(1);
    expect(said.trim()).toBe(
      '"https://example.org/planilha" isn\'t a Google Sheets link. Copy it from the address bar, or download it as .xlsx and give that file.',
    );
    expect(existsSync(out("nao-e-link/x.json"))).toBe(false);
  });
});

describe("pnpm launch:content with an --out that is no regular file", () => {
  const stops = (path: string) =>
    `${path} is a link or isn't a regular file, so nothing was read or written. Name a file with --out, and run the command again`;

  it("stops on a link, and leaves what it leads to as it was", () => {
    mkdirSync(out("ligado"), { recursive: true });
    writeFileSync(out("ligado/outro.json"), "as it was");
    symlinkSync(out("ligado/outro.json"), out("ligado/launch.json"));
    // A spreadsheet that isn't there: the command stops before it looks.
    const { code, said } = run(["nada.xlsx", "--out", "ligado/launch.json"]);
    expect(said.trim()).toBe(stops("ligado/launch.json"));
    expect(code).toBe(1);
    expect(readFileSync(out("ligado/outro.json"), "utf8")).toBe("as it was");
    expect(readdirSync(out("ligado")).sort()).toEqual([
      "launch.json",
      "outro.json",
    ]);
  });

  it("stops on a link that leads nowhere", () => {
    mkdirSync(out("solto"), { recursive: true });
    symlinkSync(out("solto/nada.json"), out("solto/launch.json"));
    const { code, said } = run([planilha(), "--out", "solto/launch.json"]);
    expect(said.trim()).toBe(stops("solto/launch.json"));
    expect(code).toBe(1);
    expect(existsSync(out("solto/nada.json"))).toBe(false);
  });

  it("stops on a folder", () => {
    mkdirSync(out("pasta/launch.json"), { recursive: true });
    const { code, said } = run(["nada.xlsx", "--out", "pasta/launch.json"]);
    expect(said.trim()).toBe(stops("pasta/launch.json"));
    expect(code).toBe(1);
  });
});
