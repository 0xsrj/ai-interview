// A small JSON file store. Enough for a prototype on one machine.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const FOLDER = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH;
const DIR = FOLDER ? new URL(`file://${FOLDER}/`) : new URL('../data/', import.meta.url);
const FILE = new URL('db.json', DIR);
mkdirSync(DIR, { recursive: true });

let db = { interviews: {}, groups: {} };
try { db = JSON.parse(readFileSync(FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

export const newId = () => randomBytes(9).toString('base64url');
export const interviews = db.interviews;
export const groups = db.groups;

let timer;
export function flush() {
  clearTimeout(timer); timer = null;
  const tmp = new URL('db.json.tmp', DIR);
  writeFileSync(tmp, JSON.stringify(db));
  renameSync(tmp, FILE);
}
export const save = () => { timer ??= setTimeout(flush, 200); };
