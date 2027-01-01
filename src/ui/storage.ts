import { newSave, parseSave, type ParseResult, type SaveData } from '../core/save.ts';

export const SAVE_KEY = 'dashline.save';
export const BACKUP_KEY = 'dashline.save.backup';

export type Loaded = { kind: 'ok'; data: SaveData; fresh: boolean } | { kind: 'bad'; reason: Exclude<ParseResult, { ok: true }>['reason'] } | { kind: 'blocked'; data: SaveData };

export function loadSave(): Loaded {
  let text: string | null;
  try { text = localStorage.getItem(SAVE_KEY); } catch { return { kind: 'blocked', data: newSave() }; }
  if (text === null) return { kind: 'ok', data: newSave(), fresh: true };
  const r = parseSave(text);
  if (!r.ok) return { kind: 'bad', reason: r.reason };
  if (r.migrated) { try { localStorage.setItem(BACKUP_KEY, text); } catch { /* a backup is nice, not needed */ } }
  return { kind: 'ok', data: r.data, fresh: false };
}

/** Returns false if the browser refused to store it. */
export function writeSave(s: SaveData): boolean {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); return true; } catch { return false; }
}

/** Keep the unreadable text aside, then start again. */
export function setAside(): void {
  try {
    const t = localStorage.getItem(SAVE_KEY);
    if (t !== null) localStorage.setItem(BACKUP_KEY, t);
    localStorage.removeItem(SAVE_KEY);
  } catch { /* nothing to keep */ }
}

export function eraseAll(): void {
  try { localStorage.removeItem(SAVE_KEY); localStorage.removeItem(BACKUP_KEY); } catch { /* nothing stored */ }
}
