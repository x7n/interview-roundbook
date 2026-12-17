import { randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Workspace } from "../server/workspace.ts";
import { assertPreserved } from "./preserved.ts";
import { snapshotSource, verifyWorkspace } from "./snapshot.ts";

export function syncPath(path: string): void {
  const fd = openSync(path, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export function preflightSpace(directory: string, sources: string[], multiplier = 4n): void {
  const space = statfsSync(directory, { bigint: true });
  const size = sources.reduce((total, source) => total + [source, `${source}-wal`, `${source}-journal`]
    .reduce((sum, path) => sum + (existsSync(path) ? BigInt(statSync(path).size) : 0n), 0n), 0n);
  if (space.bavail * space.bsize < size * multiplier + 16n * 1024n * 1024n) {
    throw new Error("There is not enough space to stage this workspace safely.");
  }
}

export function stageGeneration(profileDir: string, profile: string, id: string, source: string | null): Workspace {
  const generation = join(profileDir, "generations", id);
  const stageDir = join(generation, "profiles", profile);
  mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  if (source !== null) {
    const target = join(stageDir, "roundbook.db");
    snapshotSource(source, target);
  }
  const before = source === null ? undefined : new DatabaseSync(source, { readOnly: true });
  let workspace: Workspace | undefined;
  try {
    workspace = new Workspace(generation, profile);
    if (before) assertPreserved(before, workspace.db);
    else verifyWorkspace(workspace.db);
    return workspace;
  } catch (error) {
    workspace?.close();
    throw error;
  } finally { before?.close(); }
}

export function syncGeneration(profileDir: string, profile: string, id: string): void {
  const generations = join(profileDir, "generations");
  const generation = join(generations, id);
  const stageDir = join(generation, "profiles", profile);
  for (const path of [join(stageDir, "roundbook.db"), stageDir, join(generation, "profiles"), generation, generations]) syncPath(path);
}

export function activateGeneration(profileDir: string, pointer: Record<string, unknown>, renamed: () => void): void {
  const pending = join(profileDir, `.active-${randomUUID()}.pending`);
  try {
    const fd = openSync(pending, "wx", 0o600);
    try { writeFileSync(fd, JSON.stringify(pointer) + "\n"); fsyncSync(fd); }
    finally { closeSync(fd); }
    renameSync(pending, join(profileDir, "active.json"));
    renamed();
    syncPath(profileDir);
  } finally { rmSync(pending, { force: true }); }
}
