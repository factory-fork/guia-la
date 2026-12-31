// What pnpm launch:content writes and says, on a small spreadsheet built here.
// No run writes the real tools/launch/content/launch.json: each one that
// writes a file names its own --out, outside the repository.
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { repoRoot } from "./worker-config";

const scratch = mkdtempSync(join(tmpdir(), "launch-sheet-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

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

/** One row: text cells, and tick cells where the value is true or false. */
function row(number: number, cells: Record<string, string | boolean>): string {
  const each = Object.entries(cells)
    .map(([letter, value]) =>
      typeof value === "boolean"
        ? `<c r="${letter}${number}" t="b"><v>${value ? 1 : 0}</v></c>`
        : `<c r="${letter}${number}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`,
    )
    .join("");
  return `<row r="${number}">${each}</row>`;
}

/** Each heading under its column letter. They're written between "|" to stay short. */
const letters = (headings: string) =>
  Object.fromEntries(
    headings
      .split("|")
      .map((heading, n) => [String.fromCharCode(65 + n), heading]),
  );

/** A spreadsheet from its tabs: each is a list of rows, with its row 1 of headings. */
function spreadsheet(tabs: Record<string, string[]>): Buffer {
  const names = Object.keys(tabs);
  return zip([
    [
      "xl/workbook.xml",
      `<workbook><sheets>${names.map((name, n) => `<sheet name="${escape(name)}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join("")}</sheets></workbook>`,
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

const file = join(scratch, "planilha.xlsx");
writeFileSync(
  file,
  spreadsheet({ Start: START_FULL, Places: places(), ...OTHER_TABS }),
);
const kept = () =>
  readdirSync(join(scratch, "out")).filter((name) =>
    /^launch-.*\.json$/.test(name),
  );
describe("pnpm launch:content with an .xlsx file", () => {
  it("writes the content file, making its folder, and says what to run next", () => {
    const { code, said } = run([file, "--out", "out/launch.json"]);
    expect(code).toBe(0);
    expect(said).toContain(
      "Wrote out/launch.json: 1 place, 0 boats and 0 moto-taxis.",
    );
    expect(said).toContain(
      "Left out:\n- Places row 5, Mirante de exemplo: Draft",
    );
    expect(said).toContain("Look at these:\n- nothing");
    expect(said).toContain("pnpm launch:local --content out/launch.json");
    expect(said).not.toContain("    at ");
    const written = JSON.parse(
      readFileSync(join(scratch, "out", "launch.json"), "utf8"),
    );
    expect(written).toMatchObject({
      destination: "cotijuba",
      contact: CONTACT,
    });
    expect(written.places[0]).toMatchObject({
      slug: "praia-de-exemplo",
      offers: ["drinks", "shade"],
    });
  });

  it("keeps the file that was there when the new one differs, and says so", () => {
    const out = join(scratch, "out", "launch.json");
    expect(kept()).toEqual([]);
    const first = readFileSync(out, "utf8");
    // The same spreadsheet again: the file is already the same, so nothing is kept.
    expect(run([file, "--out", "out/launch.json"]).said).not.toContain(
      "is kept as",
    );
    expect(kept()).toEqual([]);

    const other = join(scratch, "outra.xlsx");
    writeFileSync(
      other,
      spreadsheet({
        Start: START_FULL,
        Places: places({ I: "Sombra" }),
        ...OTHER_TABS,
      }),
    );
    const { code, said } = run([other, "--out", "out/launch.json"]);
    expect(code).toBe(0);
    const [name] = kept();
    expect(name).toMatch(
      /^launch-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}[\d.-]*Z\.json$/,
    );
    expect(said).toContain(`The file that was there is kept as out/${name}`);
    expect(readFileSync(join(scratch, "out", name!), "utf8")).toBe(first);
    expect(JSON.parse(readFileSync(out, "utf8")).places[0].offers).toEqual([
      "shade",
    ]);
    // A third run writes the same again.
    run([other, "--out", "out/launch.json"]);
    expect(kept()).toEqual([name]);
  });

  it("refuses the file, one line for each problem, until they are fixed", () => {
    const out = join(scratch, "out", "recusa.json");
    const noSource = join(scratch, "sem-fonte.xlsx");
    writeFileSync(
      noSource,
      spreadsheet({
        Start: START("", ""),
        Places: places({ F: "" }),
        ...OTHER_TABS,
      }),
    );
    const { code, said } = run([noSource, "--out", "out/recusa.json"]);
    expect(code).toBe(1);
    expect(said).toContain("A launch refuses this file until this is fixed:");
    expect(said).toMatch(/fixed:\n(- [^\n]+\n)+$/);
    expect(said).toContain("\n- places.0.source: is blank\n");
    expect(said).toContain(
      "\n- fill in the name and the email on the Start tab\n",
    );
    expect(said).not.toContain("launch:local");
    // The file is written all the same: the record of what the spreadsheet holds.
    expect(JSON.parse(readFileSync(out, "utf8"))).not.toHaveProperty("contact");
  });

  it("says one line, and no stack, when it can't read the spreadsheet", () => {
    const page = join(scratch, "pagina.html");
    writeFileSync(page, "<html>Sign in to see the file</html>");
    const html = run([page, "--out", "out/x.json"]);
    expect(html.code).toBe(1);
    expect(html.said.trim()).toBe(
      `${page} isn't an .xlsx file. In Google Sheets, use File > Download > Microsoft Excel (.xlsx).`,
    );
    const missing = run([join(scratch, "nada.xlsx"), "--out", "out/x.json"]);
    expect(missing.code).toBe(1);
    expect(missing.said.trim()).toBe(
      `there's no file at ${join(scratch, "nada.xlsx")}`,
    );
    expect(readdirSync(scratch)).not.toContain("x.json");
  });

  it("names a missing tab, and the use of the command, in one line", () => {
    const noBoats = join(scratch, "sem-barcos.xlsx");
    writeFileSync(
      noBoats,
      spreadsheet({ Start: START_FULL, Places: places() }),
    );
    const tab = run([noBoats, "--out", "out/x.json"]);
    expect(tab.code).toBe(1);
    expect(tab.said.trim()).toBe("the spreadsheet has no Boats tab");

    // No run of this file names no --out: the default is the owner's own
    // tools/launch/content/launch.json, which a test must never touch.
    const nothing = run([]);
    expect(nothing.code).toBe(1);
    expect(nothing.said.trim()).toBe(
      "Use: pnpm launch:content <spreadsheet link or .xlsx file> [--out <file>]",
    );
    expect(readdirSync(scratch)).not.toContain("x.json");
  });
});

describe("pnpm launch:content with a Google Sheets link", () => {
  // No real spreadsheet has this id.
  const LINK =
    "https://docs.google.com/spreadsheets/d/1PlanilhaDeExemplo0000000000/edit?gid=0#gid=0";

  /** Run the command with Google's answer replaced by a stand-in. */
  function google(answer: { status?: number; body: string }) {
    const standIn = join(scratch, "google.mjs");
    const body = Buffer.from(answer.body).toString("base64");
    writeFileSync(
      standIn,
      `globalThis.fetch = async (url) => {
  console.log("fetched " + url);
  return new Response(Buffer.from("${body}", "base64"), { status: ${answer.status ?? 200} });
};`,
    );
    return run([LINK, "--out", "out/da-google.json"], [standIn]);
  }

  it("downloads the sheet as .xlsx and writes the file", () => {
    const { code, said } = google({ body: readFileSync(file) });
    expect(code).toBe(0);
    expect(said).toContain(
      "fetched https://docs.google.com/spreadsheets/d/1PlanilhaDeExemplo0000000000/export?format=xlsx",
    );
    expect(said).toContain(
      "Wrote out/da-google.json: 1 place, 0 boats and 0 moto-taxis.",
    );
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
    // A refusal changes nothing: the file the good answer wrote is still there.
    const written = readFileSync(
      join(scratch, "out", "da-google.json"),
      "utf8",
    );
    refused({ body: "<html>Sign in</html>" });
    refused({ status: 403, body: "no" });
    expect(readFileSync(join(scratch, "out", "da-google.json"), "utf8")).toBe(
      written,
    );
  });

  it("says when the link isn't a Google Sheets link", () => {
    const { code, said } = run([
      "https://example.org/planilha",
      "--out",
      "out/x.json",
    ]);
    expect(code).toBe(1);
    expect(said.trim()).toBe(
      '"https://example.org/planilha" isn\'t a Google Sheets link. Copy it from the address bar, or download it as .xlsx and give that file.',
    );
  });
});
