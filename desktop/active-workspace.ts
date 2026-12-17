import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Workspace } from "../server/workspace.ts";
import { activateGeneration, preflightSpace, stageGeneration, syncGeneration, syncPath } from "./generation.ts";
import { activeGeneration } from "./profile.ts";
import { RELEASE } from "./release.ts";
import { snapshotSource } from "./snapshot.ts";
import { checkStagedApp } from "./update.ts";

export class ActiveWorkspace {
  #current: Workspace;
  #guard: DatabaseSync;
  #profileDir: string;
  #poisoned = false;

  constructor(current: Workspace, guard: DatabaseSync, profileDir: string) {
    this.#current = current;
    this.#guard = guard;
    this.#profileDir = profileDir;
  }
  get profile(): string { return this.#current.profile; }
  get dir(): string { return this.#current.dir; }
  get path(): string { return this.#current.path; }
  get db(): DatabaseSync {
    if (this.#poisoned) throw new Error("Workspace activation needs recovery before further use.");
    return this.#current.db;
  }
  info() { void this.db; return this.#current.info(); }
  backup(name?: string) { void this.db; return this.#current.backup(name); }
  close(): void {
    this.#current.close();
    if (this.#guard.isOpen) this.#guard.close();
  }

  async restore(upload: string): Promise<{ keptAs: string }> {
    void this.db;
    preflightSpace(this.#profileDir, [upload, this.path]);
    const old = activeGeneration(this.#profileDir, this.profile);
    const id = randomUUID();
    const snapshots = join(this.#profileDir, "snapshots");
    const incoming = join(snapshots, `restore-input-${id}.roundbook-backup`);
    const retained = join(snapshots, `before-restore-${id}.roundbook-backup`);
    const generation = join(this.#profileDir, "generations", id);
    let next: Workspace | undefined;
    let switched = false;
    try {
      snapshotSource(upload, incoming);
      const previous = this.#current.backup();
      try { snapshotSource(previous, retained); } finally { rmSync(previous, { force: true }); }
      syncPath(snapshots);
      next = stageGeneration(this.#profileDir, this.profile, id, incoming);
      await checkStagedApp(next);
      syncGeneration(this.#profileDir, this.profile, id);
      rmSync(incoming, { force: true });
      syncPath(snapshots);
      activateGeneration(this.#profileDir, { generation: id, release: RELEASE, previousGeneration: old.id, snapshot: `before-restore-${id}.roundbook-backup` }, () => {
        const previousWorkspace = this.#current;
        this.#current = next!;
        switched = true;
        previousWorkspace.close();
      });
      return { keptAs: retained };
    } catch (error) {
      if (switched) this.#poisoned = true;
      else {
        next?.close();
        rmSync(incoming, { force: true });
        rmSync(retained, { force: true });
        rmSync(generation, { recursive: true, force: true });
      }
      throw error;
    }
  }
}
