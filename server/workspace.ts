import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readSync, realpathSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import type { Workspace as WorkspaceInfo } from "../shared/types.ts";
import { catalogVersion, readBundledCatalog, syncCatalog } from "./catalog.ts";
import { APPLICATION_ID, get, newId, openDatabase, SCHEMA_VERSION } from "./db.ts";
import { lastSearch } from "./discovery/search.ts";
import { AppError } from "./errors.ts";
import { lockWorkspace } from "./writer-lock.ts";

const SOURCE_DIR = fileURLToPath(new URL("..", import.meta.url));
const DATABASE = "roundbook.db";
const TEMPORARY = /^\.(backup|restore)-/;

export function defaultHome(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (env.ROUNDBOOK_HOME) return resolve(env.ROUNDBOOK_HOME);
  if (platform === "darwin") return join(homedir(), "Library", "Application Support", "Interview Roundbook");
  if (platform === "win32") return join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Interview Roundbook");
  return join(env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "interview-roundbook");
}

const inside = (child: string, parent: string): boolean => {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith(`..${sep}`) && path !== ".." && resolve(parent, path) === child);
};

/** One person's private workspace: a single database file that only this process may open. */
export class Workspace {
  readonly profile: string;
  readonly dir: string;
  #db: DatabaseSync;
  #writer: DatabaseSync;

  constructor(home: string, profile: string) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(profile)) {
      throw new Error("Profile names use letters, digits, hyphens and underscores, up to 40 characters.");
    }
    this.profile = profile;
    const requested = join(resolve(home), "profiles", profile);
    if (inside(requested, resolve(SOURCE_DIR))) {
      throw new Error("Private work can't be kept inside the Roundbook source folder, where it could be committed. Choose another ROUNDBOOK_HOME.");
    }
    mkdirSync(requested, { recursive: true, mode: 0o700 });
    this.dir = realpathSync(requested);
    if (inside(this.dir, realpathSync(SOURCE_DIR))) {
      throw new Error("Private work can't be kept inside the Roundbook source folder, where it could be committed. Choose another ROUNDBOOK_HOME.");
    }
    this.#writer = lockWorkspace(this.dir, this.profile);
    let opened: DatabaseSync | undefined;
    try {
      this.#db = opened = this.#open();
      // A crash during a backup or restore can leave its temporary copy of private work.
      for (const name of readdirSync(this.dir)) if (TEMPORARY.test(name)) rmSync(join(this.dir, name));
    } catch (error) {
      if (opened?.isOpen) opened.close();
      this.#writer.close();
      throw error;
    }
  }

  get db(): DatabaseSync {
    return this.#db;
  }

  get path(): string {
    return join(this.dir, DATABASE);
  }

  #open(): DatabaseSync {
    const fresh = !existsSync(this.path);
    if (fresh) closeSync(openSync(this.path, "a", 0o600));
    const db = new DatabaseSync(this.path);
    try {
      // Older Roundbooks do not take the separate writer guard, so they must also be excluded from the open database.
      db.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;");
    } catch {
      db.close();
      throw new Error(`The "${this.profile}" profile is already open in another Roundbook. Use that window, or close it first.`);
    }
    try {
      // An upgrade rewrites the file's layout, so a copy in the old layout is kept first.
      const { user_version: version } = get<{ user_version: number }>(db, "PRAGMA user_version")!;
      if (version > 0 && version < SCHEMA_VERSION) {
        const copy = join(this.dir, `before-upgrade-v${version}-${new Date().toISOString().replace(/[:.]/g, "-")}.roundbook-backup`);
        db.prepare("VACUUM INTO ?").run(copy);
        chmodSync(copy, 0o600);
      }
      openDatabase(db);
      syncCatalog(db, readBundledCatalog());
    } catch (error) {
      // An open that fails must not keep the file locked for the rest of the process.
      db.close();
      throw error;
    }
    return db;
  }

  close(): void {
    if (this.#db.isOpen) this.#db.close();
    if (this.#writer.isOpen) this.#writer.close();
  }

  info(): WorkspaceInfo {
    const counts = get<{ catalog: number; own: number }>(
      this.#db,
      `SELECT coalesce(sum(origin = 'catalog' AND retired = 0), 0) AS catalog, coalesce(sum(origin = 'private'), 0) AS own FROM questions`,
    )!;
    const search = lastSearch(this.#db);
    return {
      profile: this.profile,
      dataDir: this.dir,
      catalogVersion: catalogVersion(this.#db),
      catalogCount: counts.catalog,
      privateQuestions: counts.own,
      lastSearch: search && { role: search.role, location: search.location, keywords: search.keywords, roles: search.roles },
    };
  }

  /** Writes one consistent, self-contained copy of everything in the workspace and returns its path. */
  backup(name = `.backup-${newId()}`): string {
    const target = join(this.dir, name);
    this.#db.prepare("VACUUM INTO ?").run(target);
    chmodSync(target, 0o600);
    return target;
  }

  /**
   * Replaces the workspace with a backup. The file is checked in full first,
   * and the current workspace is kept beside it, so nothing is lost if the
   * wrong backup was chosen.
   */
  restore(upload: string): { keptAs: string } {
    checkBackup(upload);
    const keptAs = `before-restore-${new Date().toISOString().replace(/[:.]/g, "-")}.roundbook-backup`;
    const kept = this.backup(keptAs);
    this.#db.close();
    try {
      rmSync(`${this.path}-journal`, { force: true });
      renameSync(upload, this.path);
      this.#db = this.#open();
    } catch (error) {
      if (this.#db.isOpen) this.#db.close();
      copyFileSync(kept, this.path);
      this.#db = this.#open();
      throw error;
    }
    return { keptAs };
  }
}

function checkBackup(path: string): void {
  const refused = new AppError(422, "That file is not a Roundbook backup. Your current work is unchanged.");
  const header = Buffer.alloc(16);
  const file = openSync(path, "r");
  readSync(file, header, 0, 16, 0);
  closeSync(file);
  if (header.toString("latin1") !== "SQLite format 3\0") throw refused;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA trusted_schema = OFF;");
    if (get<{ application_id: number }>(db, "PRAGMA application_id")?.application_id !== APPLICATION_ID) throw refused;
    if (get<{ user_version: number }>(db, "PRAGMA user_version")!.user_version > SCHEMA_VERSION) {
      throw new AppError(422, "That backup was made by a newer version of Roundbook. Update Roundbook, then restore it.");
    }
    const damaged = get<{ integrity_check: string }>(db, "PRAGMA integrity_check")?.integrity_check !== "ok" || get(db, "PRAGMA foreign_key_check");
    if (damaged) throw new AppError(422, "That backup is damaged. Your current work is unchanged.");
  } catch (error) {
    throw error instanceof AppError ? error : refused;
  } finally {
    db.close();
  }
}
