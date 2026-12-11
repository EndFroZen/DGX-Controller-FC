import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DB_PATH =
  process.env.DGX_DB_PATH ?? path.join(process.cwd(), "data", "dgx-monitor.db");

/** Name the server's own machine is stored under. */
export const LOCAL_HOST = process.env.DGX_HOST_NAME || os.hostname();

const g = globalThis as unknown as { __dgxDb?: DatabaseSync };

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS hosts (
    host        TEXT PRIMARY KEY,
    last_seen   INTEGER NOT NULL,      -- unix ms of the latest sample
    snapshot    TEXT NOT NULL          -- latest sample as JSON
  );

  CREATE TABLE IF NOT EXISTS system_metrics (
    host        TEXT NOT NULL,
    ts          INTEGER NOT NULL,      -- unix ms
    cpu_util    REAL,                  -- %
    cpu_temp    REAL,                  -- °C (max thermal zone)
    mem_used    INTEGER,               -- MiB
    mem_total   INTEGER,               -- MiB
    swap_used   INTEGER,               -- MiB
    swap_total  INTEGER,               -- MiB
    disk_used   INTEGER,               -- GiB (/)
    disk_total  INTEGER,               -- GiB (/)
    load1       REAL,
    load5       REAL,
    load15      REAL,
    net_rx      REAL,                  -- bytes/s (all non-lo interfaces)
    net_tx      REAL,                  -- bytes/s
    PRIMARY KEY (host, ts)
  );

  CREATE TABLE IF NOT EXISTS gpu_metrics (
    host        TEXT NOT NULL,
    ts          INTEGER NOT NULL,
    gpu_index   INTEGER NOT NULL,
    name        TEXT,
    temp        REAL,                  -- °C
    util        REAL,                  -- %
    mem_util    REAL,                  -- %
    mem_used    REAL,                  -- MiB (null on unified-memory GB10)
    mem_total   REAL,                  -- MiB
    power       REAL,                  -- W
    power_limit REAL,                  -- W
    sm_clock    REAL,                  -- MHz
    PRIMARY KEY (host, ts, gpu_index)
  );

  CREATE TABLE IF NOT EXISTS gpu_processes (
    host        TEXT NOT NULL,
    ts          INTEGER NOT NULL,
    pid         INTEGER NOT NULL,
    name        TEXT,
    used_memory REAL,                  -- MiB
    PRIMARY KEY (host, ts, pid)
  );

  CREATE INDEX IF NOT EXISTS system_metrics_ts ON system_metrics (ts);
  CREATE INDEX IF NOT EXISTS gpu_metrics_ts ON gpu_metrics (ts);
  CREATE INDEX IF NOT EXISTS gpu_processes_ts ON gpu_processes (ts);
`;

const TABLES = ["system_metrics", "gpu_metrics", "gpu_processes"] as const;

/** Databases from the single-machine version have no host column: move their rows over as LOCAL_HOST. */
function migrate(db: DatabaseSync) {
  const cols = db.prepare("PRAGMA table_info(system_metrics)").all() as { name: string }[];
  if (cols.length === 0 || cols.some((c) => c.name === "host")) return;
  db.exec("BEGIN");
  try {
    for (const t of TABLES) db.exec(`ALTER TABLE ${t} RENAME TO ${t}_old`);
    db.exec(SCHEMA);
    for (const t of TABLES) {
      const names = (db.prepare(`PRAGMA table_info(${t}_old)`).all() as { name: string }[])
        .map((c) => c.name)
        .join(",");
      db.prepare(`INSERT INTO ${t} (host,${names}) SELECT ?,${names} FROM ${t}_old`).run(LOCAL_HOST);
      db.exec(`DROP TABLE ${t}_old`);
    }
    db.exec("COMMIT");
    console.log(`[dgx-db] migrated existing rows to host "${LOCAL_HOST}"`);
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

function open(): DatabaseSync {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;");
  migrate(db);
  db.exec(SCHEMA);
  return db;
}

export function getDb(): DatabaseSync {
  if (!g.__dgxDb) g.__dgxDb = open();
  return g.__dgxDb;
}

export const DB_FILE = DB_PATH;
