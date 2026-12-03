import type { StorageLike } from "./storage.ts";

/** Journaled two-key write. If interrupted, replay completes the exact same pair. */
export function commitGravePair(storage:StorageLike,journalKey:string,runKey:string,metaKey:string,runBackupKey:string,metaBackupKey:string,run:string|null,meta:string):boolean {
  try {
    storage.setItem(journalKey,JSON.stringify({runKey,metaKey,runBackupKey,metaBackupKey,run,meta}));
    if(run===null)storage.removeItem(runBackupKey);else storage.setItem(runBackupKey,run);
    storage.setItem(metaBackupKey,meta);
    if(run===null)storage.removeItem(runKey);else storage.setItem(runKey,run);
    storage.setItem(metaKey,meta);
    storage.removeItem(journalKey);
    return true;
  } catch { return false; }
}

export function resumeGravePair(storage:StorageLike,journalKey:string,runKey:string,metaKey:string,runBackupKey:string,metaBackupKey:string,validRun:(v:unknown)=>unknown,validMeta:(v:unknown)=>unknown):"none"|"replayed"|"invalid"|"failed" {
  try {
    const raw=storage.getItem(journalKey);
    if(!raw)return "none";
    let journal:unknown;
    try { journal=JSON.parse(raw); } catch { return "invalid"; }
    if(!journal||typeof journal!=="object")return "invalid";
    const j=journal as Record<string,unknown>;
    if(j.runKey!==runKey||j.metaKey!==metaKey||(j.runBackupKey!==undefined&&j.runBackupKey!==runBackupKey)||(j.metaBackupKey!==undefined&&j.metaBackupKey!==metaBackupKey)||(j.run!==null&&typeof j.run!=="string")||typeof j.meta!=="string")return "invalid";
    try { if((j.run!==null&&!validRun(JSON.parse(j.run as string)))||!validMeta(JSON.parse(j.meta)))return "invalid"; } catch { return "invalid"; }
    if(j.run===null)storage.removeItem(runBackupKey);else storage.setItem(runBackupKey,j.run as string);
    storage.setItem(metaBackupKey,j.meta);
    if(j.run===null)storage.removeItem(runKey);else storage.setItem(runKey,j.run as string);
    storage.setItem(metaKey,j.meta);
    storage.removeItem(journalKey);
    return "replayed";
  } catch { return "failed"; }
}
