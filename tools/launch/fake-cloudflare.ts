// TEST-ONLY. A stand-in for the parts of Cloudflare's API that the launch
// commands reach through the real cf CLI, on this computer. Databases are
// real SQLite, so migrations and content are really applied and rolled back.
// It shows that the commands, their flags and their order work; only the test
// site can show that Cloudflare itself accepts them.
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

interface Database {
  uuid: string;
  name: string;
  db: DatabaseSync;
  /** Every state the database can go back to, by bookmark. */
  bookmarks: Map<string, string>;
}
interface Version {
  id: string;
  number: number;
  metadata: { created_on: string; author_email: string; source: string };
  annotations: Record<string, string>;
  resources: { script: object; script_runtime: object; bindings: never[] };
}
interface Script {
  versions: Version[];
  deployments: {
    id: string;
    created_on: string;
    author_email: string;
    source: string;
    strategy: "percentage";
    annotations: Record<string, string>;
    versions: { version_id: string; percentage: number }[];
  }[];
  domains: string[];
  /** The cron triggers last sent for the script. */
  crons: string[];
  /** The plain-text settings of the newest version. */
  vars: Record<string, string>;
}

export interface FakeCloudflare {
  url: string;
  databases: Map<string, Database>;
  scripts: Map<string, Script>;
  /** While true, a new version is refused, as when Cloudflare is down. */
  refuseVersions: boolean;
  /** While true, a database can't go back to a bookmark. */
  refuseRestores: boolean;
  /** While true, a version that exists can't go back online. */
  refuseRollbacks: boolean;
  /** Fail connecting a domain, which cf does after the version is online. */
  refuseDomains: boolean;
  /** A Worker secret changed since the older versions, so Cloudflare takes them back only with `force`. */
  secretsChanged: boolean;
  /** What Cloudflare says last changed the Worker: "cf", "api" or "dash". */
  lastDeployedFrom: string;
  /** Requests this stand-in doesn't know; a test expects none. */
  unknown: string[];
  /** Every request that changed something on an account, as `METHOD /accounts/<id>/…`, oldest first. */
  writes: string[];
  accounts: { id: string; name: string }[];
  close(): Promise<void>;
}

const ACCOUNT = "0123456789abcdef0123456789abcdef";

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export async function startFakeCloudflare(): Promise<FakeCloudflare> {
  const databases = new Map<string, Database>();
  const scripts = new Map<string, Script>();
  const unknown: string[] = [];
  const uploads = new Map<string, string>();
  const accounts = [{ id: ACCOUNT, name: "Rehearsal" }];
  let clock = Date.parse("2026-12-26T10:00:00Z");
  const now = () => new Date((clock += 60_000)).toISOString();

  const byId = (id: string) =>
    [...databases.values()].find((d) => d.uuid === id || d.name === id);
  // Node's DatabaseSync.serialize() isn't available on every supported Node
  // build, so keep bookmarks as a complete SQL snapshot of the real database.
  const snapshot = (db: DatabaseSync): string => {
    const schema = db
      .prepare(
        "SELECT type, name, sql FROM sqlite_master WHERE type IN ('table', 'index', 'trigger', 'view') AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, rowid",
      )
      .all() as { type: string; name: string; sql: string }[];
    const hasSequence =
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'",
        )
        .get() !== undefined;
    const sequences = hasSequence
      ? (db.prepare("SELECT name, seq FROM sqlite_sequence").all() as {
          name: string;
          seq: number;
        }[])
      : [];
    return JSON.stringify({
      schema: schema.map(({ type, name, sql }) => ({ type, name, sql })),
      tables: schema
        .filter((s) => s.type === "table")
        .map(({ name }) => ({
          name,
          rows: db.prepare(`SELECT * FROM "${name}"`).all(),
        })),
      sequences,
    });
  };
  const fromSnapshot = (state: string): DatabaseSync => {
    const db = new DatabaseSync(":memory:");
    const {
      schema,
      tables,
      sequences = [],
    } = JSON.parse(state) as {
      schema: { type: string; name: string; sql: string }[];
      tables: { name: string; rows: Record<string, unknown>[] }[];
      sequences?: { name: string; seq: number }[];
    };
    // The snapshot is a consistent whole. Restore it with foreign key checks
    // off, then turn them back on: table creation order need not match every
    // foreign key, and unique indexes are recreated after the rows.
    db.exec("PRAGMA foreign_keys = OFF");
    for (const item of schema) {
      if (item.type === "table" || item.type === "view") db.exec(item.sql);
    }
    for (const table of tables) {
      const columns = Object.keys(table.rows[0] ?? {});
      if (columns.length === 0) continue;
      const insert = db.prepare(
        `INSERT INTO "${table.name}" (${columns
          .map((c) => `"${c}"`)
          .join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      );
      for (const row of table.rows) {
        insert.run(...columns.map((c) => (row[c] ?? null) as SQLInputValue));
      }
    }
    if (sequences.length > 0) {
      const updateSeq = db.prepare(
        "UPDATE sqlite_sequence SET seq = ? WHERE name = ?",
      );
      const insertSeq = db.prepare(
        "INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)",
      );
      for (const { name, seq } of sequences) {
        if (updateSeq.run(seq, name).changes === 0) {
          insertSeq.run(name, seq);
        }
      }
    }
    for (const item of schema) {
      if (item.type === "index" || item.type === "trigger") db.exec(item.sql);
    }
    db.exec("PRAGMA foreign_keys = ON");
    return db;
  };
  const bookmark = (database: Database) => {
    const id = `${String(database.bookmarks.size).padStart(8, "0")}-00000000-00004c6d-${randomUUID().replaceAll("-", "")}`;
    database.bookmarks.set(id, snapshot(database.db));
    return id;
  };
  const query = (database: Database, sql: string) => {
    // One result per statement, as D1 answers.
    if (/^\s*(SELECT|PRAGMA)/i.test(sql)) {
      return [
        {
          results: database.db.prepare(sql).all(),
          success: true,
          meta: { duration: 1 },
        },
      ];
    }
    database.db.exec(sql);
    return [{ results: [], success: true, meta: { duration: 1 } }];
  };

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://fake");
      const path = url.pathname.replace("/client/v4", "");
      const method = request.method ?? "GET";
      const raw = await bodyOf(request);
      // Kept with the account it went to: the stand-in serves every account
      // from the same tables, so the path is the only place they differ.
      if (method !== "GET" && path.startsWith("/accounts/"))
        fake.writes.push(`${method} ${path}${url.search}`);
      const body = () => JSON.parse(raw.toString("utf8") || "{}");
      const answer = (
        result: unknown,
        status = 200,
        errors: unknown[] = [],
      ) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            success: status < 400,
            errors,
            messages: [],
            result,
            result_info: {
              page: 1,
              per_page: 100,
              count: 1,
              total_count: 1,
              total_pages: 1,
            },
          }),
        );
      };
      const missing = (code: number, message: string) =>
        answer(null, 404, [{ code, message }]);

      if (path === "/user/tokens/verify") return answer({ status: "active" });
      if (path === "/user") return answer({ email: "owner@example.org" });
      if (path === "/accounts") return answer(accounts);
      if (path === "/memberships") {
        return answer(accounts.map((account) => ({ id: account.id, account })));
      }

      // D1.
      const d1 =
        /^\/accounts\/\w+\/d1\/database(?:\/([^/]+))?(?:\/(.+))?$/.exec(path);
      if (d1) {
        const [, id, action] = d1;
        const shown = (d: Database) => ({
          uuid: d.uuid,
          name: d.name,
          version: "production",
        });
        if (id === undefined) {
          if (method === "POST") {
            const { name } = body() as { name: string };
            const created: Database = {
              uuid: randomUUID(),
              name,
              db: new DatabaseSync(":memory:"),
              bookmarks: new Map(),
            };
            databases.set(name, created);
            return answer(shown(created));
          }
          const wanted = url.searchParams.get("name");
          return answer(
            [...databases.values()]
              .filter((d) => wanted === null || d.name === wanted)
              .map(shown),
          );
        }
        const database = byId(id);
        if (database === undefined) return missing(7404, "database not found");
        if (action === undefined) return answer(shown(database));
        if (action === "query") {
          return answer(query(database, (body() as { sql: string }).sql));
        }
        if (action === "time_travel/bookmark") {
          return answer({ bookmark: bookmark(database) });
        }
        if (action === "time_travel/restore") {
          if (fake.refuseRestores) return missing(7500, "Refused for a test.");
          const target = url.searchParams.get("bookmark") ?? "";
          const state = database.bookmarks.get(target);
          if (state === undefined) return missing(7500, "no such bookmark");
          const previous = bookmark(database);
          database.db.close();
          database.db = fromSnapshot(state);
          return answer({
            bookmark: target,
            previous_bookmark: previous,
            message: "ok",
          });
        }
        if (action === "import") {
          const step = body() as {
            action: string;
            etag?: string;
            filename?: string;
          };
          if (step.action === "init") {
            const etag = step.etag ?? "";
            if (uploads.has(etag)) {
              // Loaded before: D1 may answer without running it again.
              return answer({
                success: true,
                status: "complete",
                type: "import",
                messages: [],
                result: {
                  num_queries: 0,
                  final_bookmark: "",
                  meta: {
                    duration: 0,
                    rows_read: 0,
                    rows_written: 0,
                    size_after: 0,
                  },
                },
              });
            }
            return answer({
              success: true,
              filename: etag,
              upload_url: `${origin()}/upload/${etag}`,
            });
          }
          database.db.exec(uploads.get(step.filename ?? "") ?? "");
          return answer({
            success: true,
            status: "complete",
            type: "import",
            messages: [],
            result: {
              num_queries: 1,
              final_bookmark: "",
              meta: {
                duration: 1,
                rows_read: 0,
                rows_written: 1,
                size_after: 1,
              },
            },
          });
        }
      }
      const upload = /^\/upload\/(\w+)$/.exec(path);
      if (upload && method === "PUT") {
        uploads.set(upload[1]!, raw.toString("utf8"));
        response.writeHead(200, { etag: `"${upload[1]}"` });
        return response.end();
      }

      // Workers.
      if (/\/workers\/subdomain$/.test(path))
        return answer({ subdomain: "rehearsal" });
      const worker =
        /^\/accounts\/\w+\/workers\/(?:scripts|services|workers)\/([^/]+)(?:\/(.+))?$/.exec(
          path,
        );
      if (worker) {
        const [, name = "", action = ""] = worker;
        const script = scripts.get(name);
        const deploy = (
          versionId: string,
          annotations: Record<string, string>,
        ) => {
          scripts.get(name)?.deployments.push({
            id: randomUUID(),
            created_on: now(),
            author_email: "owner@example.org",
            source: "cf",
            strategy: "percentage",
            annotations,
            versions: [{ version_id: versionId, percentage: 100 }],
          });
        };
        const create = () => {
          const form =
            /name="metadata"[^\r]*(?:\r\n[^\r]+)*\r\n\r\n([\s\S]*?)\r\n--/.exec(
              raw.toString("latin1"),
            );
          const metadata = JSON.parse(form?.[1] ?? "{}") as {
            annotations?: Record<string, string>;
            bindings?: { type: string; name: string; text?: string }[];
          };
          const target = script ?? {
            versions: [],
            deployments: [],
            domains: [],
            crons: [],
            vars: {},
          };
          scripts.set(name, target);
          target.vars = Object.fromEntries(
            (metadata.bindings ?? [])
              .filter((b) => b.type === "plain_text")
              .map((b) => [b.name, b.text ?? ""]),
          );
          const version: Version = {
            id: randomUUID(),
            number: target.versions.length + 1,
            metadata: {
              created_on: now(),
              author_email: "owner@example.org",
              source: "cf",
            },
            annotations: metadata.annotations ?? {},
            resources: { script: {}, script_runtime: {}, bindings: [] },
          };
          target.versions.push(version);
          return version;
        };
        if (action === "assets-upload-session") {
          return answer({ jwt: "session", buckets: [] });
        }
        const creates =
          (action === "" && method === "PUT") ||
          (action === "versions" && method === "POST");
        if (creates && fake.refuseVersions) {
          return missing(10021, "Refused for a test.");
        }
        if (action === "" && method === "PUT") {
          const version = create();
          deploy(version.id, version.annotations);
          return answer({
            id: name,
            tag: "tag",
            etag: "etag",
            deployment_id: version.id,
            startup_time_ms: 20,
            entry_point: "index.js",
          });
        }
        if (path.includes("/workers/workers/") && action === "subdomain") {
          return answer({
            subdomain: { enabled: true, previews_enabled: false },
          });
        }
        if (script === undefined) {
          if (action === "versions" && method === "POST")
            return answer(create());
          return missing(10007, "This Worker does not exist on your account.");
        }
        if (path.includes("/workers/workers/") && action === "versions") {
          return answer({
            items: [...script.versions].reverse().map((v) => ({
              id: v.id,
              created_on: v.metadata.created_on,
              annotations: v.annotations,
              number: v.number,
              source: v.metadata.source,
            })),
          });
        }
        if (action === "" && path.includes("/workers/workers/"))
          return answer({
            subdomain: {
              enabled: true,
              previews_enabled: false,
              url: `https://${name}.rehearsal.workers.dev`,
            },
          });
        if (action === "")
          return answer({
            default_environment: {
              environment: "production",
              script: { tag: "tag", last_deployed_from: fake.lastDeployedFrom },
            },
          });
        if (action === "versions" && method === "POST") return answer(create());
        if (action === "versions")
          return answer(
            [...script.versions].reverse().map((v) => ({
              id: v.id,
              created_on: v.metadata.created_on,
              annotations: v.annotations,
              number: v.number,
              source: v.metadata.source,
            })),
          );
        if (action.startsWith("versions/")) {
          return answer(
            script.versions.find((v) => action === `versions/${v.id}`),
          );
        }
        if (action === "deployments" && method === "POST") {
          if (fake.refuseRollbacks) {
            return missing(10021, "Refused for a test.");
          }
          if (fake.secretsChanged && url.searchParams.get("force") !== "true") {
            return missing(
              10220,
              "The following secrets have changed: EXAMPLE_SECRET",
            );
          }
          const sent = body() as {
            versions: { version_id: string }[];
            annotations?: Record<string, string>;
          };
          deploy(sent.versions[0]!.version_id, sent.annotations ?? {});
          return answer({ id: randomUUID() });
        }
        if (action === "deployments")
          return answer({ deployments: [...script.deployments].reverse() });
        if (action === "secrets") return answer([]);
        if (action === "settings" || action === "script-settings") {
          return answer({ bindings: [], annotations: {} });
        }
        if (action === "subdomain")
          return answer({ enabled: true, previews_enabled: false });
        if (action === "schedules") {
          if (method === "PUT")
            script.crons = (body() as { cron: string }[]).map((s) => s.cron);
          return answer({ schedules: script.crons.map((cron) => ({ cron })) });
        }
        if (action === "domains/records" || action === "domains/changeset") {
          if (method === "PUT" && fake.refuseDomains) {
            return missing(10021, "Domain refused for a test.");
          }
          if (method === "PUT")
            script.domains = (
              body() as { origins: { hostname: string }[] }
            ).origins.map((o) => o.hostname);
          return answer({
            added: [],
            removed: [],
            updated: [],
            conflicting: [],
          });
        }
      }
      unknown.push(`${method} ${path}${url.search}`);
      return missing(10000, `the stand-in doesn't know ${method} ${path}`);
    })().catch((error: unknown) => {
      unknown.push(`${request.method} ${request.url}: ${String(error)}`);
      response.writeHead(500).end();
    });
  });
  server.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = () => {
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("closed");
    return `http://127.0.0.1:${address.port}`;
  };
  const fake: FakeCloudflare = {
    url: origin(),
    refuseVersions: false,
    refuseRestores: false,
    refuseRollbacks: false,
    refuseDomains: false,
    secretsChanged: false,
    lastDeployedFrom: "cf",
    databases,
    scripts,
    unknown,
    writes: [],
    accounts,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
  return fake;
}
