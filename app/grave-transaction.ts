import type { StorageLike } from "./storage.ts";

/** Journaled two-key write. If interrupted, replay completes the exact same pair. */
export function commitGravePair(storage:StorageLike,journalKey:string,runKey:string,metaKey:string,run:string,meta:string):boolean {
  try {
    storage.setItem(journalKey,JSON.stringify({runKey,metaKey,run,meta}));
    storage.setItem(runKey,run);
    storage.setItem(metaKey,meta);
    storage.removeItem(journalKey);
    return true;
  } catch { return false; }
}

export function resumeGravePair(storage:StorageLike,journalKey:string,runKey:string,metaKey:string,validRun:(v:unknown)=>unknown,validMeta:(v:unknown)=>unknown):"none"|"replayed"|"invalid"|"failed" {
  try {
    const raw=storage.getItem(journalKey);
    if(!raw)return "none";
    let journal:unknown;
    try { journal=JSON.parse(raw); } catch { return "invalid"; }
    if(!journal||typeof journal!=="object")return "invalid";
    const j=journal as Record<string,unknown>;
    if(j.runKey!==runKey||j.metaKey!==metaKey||typeof j.run!=="string"||typeof j.meta!=="string")return "invalid";
    try { if(!validRun(JSON.parse(j.run))||!validMeta(JSON.parse(j.meta)))return "invalid"; } catch { return "invalid"; }
    storage.setItem(runKey,j.run);
    storage.setItem(metaKey,j.meta);
    storage.removeItem(journalKey);
    return "replayed";
  } catch { return "failed"; }
}
