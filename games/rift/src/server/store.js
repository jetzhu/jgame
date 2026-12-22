// Rift Command: running online games on disk, so they survive a server restart or deploy (DESIGN.md §3, "Restarts").
//
// One room = two files in the data dir (RIFT_DATA), both 0600 in a 0700 dir (the header holds the seat tokens):
//   <ID>.json  header: setup, seats (tokens, claims), flags, sim version, commands queued for the next turn. Small;
//              rewritten whole (temp file + rename, so it is either the old or the new one) when the room changes.
//   <ID>.log   one line per closed turn, appended before the turn is sent: `[n]` (no commands) or `[n, [[seat, cmd], ...]]`.
//              Turns are numbered from 0 without gaps. A torn last line (a crash in the middle of a write) or anything
//              after the first bad line is ignored and cut off before the next append.
// Writes are synchronous and go to the page cache (no fsync): a crash of the process loses nothing that was sent, a
// power cut may lose the last seconds. The store does file I/O only; RoomHub decides what goes into a header.
//
// A room whose write fails (disk full, a short write) or whose log passes `maxLog` is dropped from the store for good:
// its files are deleted and nothing more is written for it, so the game goes on in memory only and a restart cannot
// bring it back behind the turns its players already ran. Restoring reads at most `maxRestore` bytes of logs in all
// (smallest first), so a restart needs far less memory than the unit's limit.
import fs from 'node:fs';
import path from 'node:path';

export const KEEP_MS = 24 * 3600_000; // files untouched this long are deleted on start
// Restoring holds every turn with commands in memory (as the running hub did), about 3-4 bytes of heap per byte of log
// and up to 8 MB of RSS per MB while it reads: 8 MB of logs peak near 120 MB, at the unit's MemoryHigh=120M and well
// inside MemoryMax=180M. A 2-hour game writes about 0.65 MB of empty turns plus its commands (8 players each giving
// an order every 2 s: about 4 MB more).
export const MAX_LOG = 6 * 1024 * 1024; // bytes of one room's log; past it the room goes on in memory only
export const MAX_RESTORE = 8 * 1024 * 1024; // bytes of logs read back on start, all rooms together
const ID_RE = /^[A-Z0-9]{1,16}$/;

export class RoomStore {
  /**
   * @param {string} dir created (0700) if missing
   * @param {object} [o]
   * @param {(...a:any[]) => void} [o.log]
   * @param {() => number} [o.now] milliseconds (pruning)
   * @param {number} [o.maxLog] bytes of one room's log; past it the room is dropped from the store
   * @param {number} [o.maxRestore] bytes of logs load() reads in all
   */
  constructor(dir, { log = () => {}, now = Date.now, maxLog = MAX_LOG, maxRestore = MAX_RESTORE } = {}) {
    this.dir = path.resolve(dir);
    this.log = log;
    this.now = now;
    this.maxLog = maxLog;
    this.maxRestore = maxRestore;
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    fs.chmodSync(this.dir, 0o700);
    this.fds = new Map(); // room id -> fd of its open log
    this.sizes = new Map(); // room id -> bytes in its log
    this.off = new Set(); // room ids dropped from the store (a write failed, the log grew too big): never written again
  }

  /** Is room `id` still kept (false once a write failed or its log grew too big)? */
  keeps(id) {
    return !this.off.has(id);
  }

  file(id, ext) {
    if (!ID_RE.test(id)) throw new Error(`bad room id ${JSON.stringify(id)}`);
    return path.join(this.dir, id + ext);
  }

  /**
   * Prune and read back every room: [{ header, turns: [[n, c], ...] (non-empty turns), n (turns closed) }].
   * Files older than KEEP_MS, logs without a header, temp files, unreadable headers, headers `keep` rejects (read
   * before the log, e.g. games past their time limit), logs over `maxLog` and logs past the `maxRestore` budget
   * (smallest logs first) are deleted.
   * @param {(header: object) => boolean} [keep]
   */
  load(keep = () => true) {
    let names;
    try {
      names = fs.readdirSync(this.dir);
    } catch (e) {
      this.log('rift: cannot read the data dir', e.message);
      return [];
    }
    const cutoff = this.now() - KEEP_MS;
    const out = [];
    const mtime = (f) => {
      try {
        return fs.statSync(f).mtimeMs;
      } catch {
        return -Infinity;
      }
    };
    for (const name of names) {
      const full = path.join(this.dir, name);
      const m = name.match(/^([A-Z0-9]{1,16})\.(json|log)$/);
      if (!m) {
        if (name.endsWith('.tmp')) this.unlink(full);
        continue;
      }
      const [, id, ext] = m;
      if (ext === 'log') {
        if (!names.includes(`${id}.json`)) this.unlink(full);
        continue;
      }
      const logFile = this.file(id, '.log');
      if (Math.max(mtime(full), mtime(logFile)) < cutoff) {
        this.remove(id);
        continue;
      }
      let header;
      try {
        header = JSON.parse(fs.readFileSync(full, 'utf8'));
        if (!header || typeof header !== 'object' || header.id !== id) throw new Error('not a room header');
      } catch (e) {
        this.log(`rift: dropping unreadable room ${id}: ${e.message}`);
        this.remove(id);
        continue;
      }
      if (!keep(header)) {
        this.remove(id);
        continue;
      }
      let size = 0;
      try {
        size = fs.statSync(logFile).size;
      } catch {
        /* no turns yet */
      }
      if (size > this.maxLog) {
        this.log(`rift: dropping stored room ${id}: its log is too big (${size} bytes)`);
        this.remove(id);
        continue;
      }
      out.push({ id, header, size });
    }
    out.sort((a, b) => a.size - b.size || (a.id < b.id ? -1 : 1));
    let budget = this.maxRestore;
    const rooms = [];
    for (const { id, header, size } of out) {
      if (size > budget) {
        this.log(`rift: dropping stored room ${id}: no memory budget left to restore it`);
        this.remove(id);
        continue;
      }
      budget -= size;
      rooms.push({ header, ...this.readLog(id) });
    }
    return rooms;
  }

  /** The turns of a room's log; cuts off a torn or bad tail so the next append starts on a clean line. */
  readLog(id) {
    const f = this.file(id, '.log');
    let buf;
    try {
      buf = fs.readFileSync(f);
    } catch {
      return { turns: [], n: 0 };
    }
    const turns = [];
    let n = 0;
    let pos = 0; // end of the last good line
    while (pos < buf.length) {
      const nl = buf.indexOf(10, pos);
      if (nl < 0) break; // torn last line
      let rec;
      try {
        rec = JSON.parse(buf.toString('utf8', pos, nl));
      } catch {
        break;
      }
      if (!Array.isArray(rec) || rec[0] !== n || (rec.length > 1 && !Array.isArray(rec[1]))) break;
      if (rec.length > 1 && rec[1].length) turns.push([n, rec[1]]);
      n++;
      pos = nl + 1;
    }
    if (pos < buf.length) {
      this.log(`rift: room ${id}: ignoring ${buf.length - pos} bytes after turn ${n - 1}`);
      try {
        fs.truncateSync(f, pos);
      } catch (e) {
        this.log(`rift: room ${id}: cannot truncate its log: ${e.message}`);
      }
    }
    return { turns, n };
  }

  /** Replace the header of room `id` with `obj` (atomic: temp file + rename). */
  saveHeader(id, obj) {
    if (this.off.has(id)) return;
    const f = this.file(id, '.json');
    const tmp = `${f}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
      fs.renameSync(tmp, f);
    } catch (e) {
      this.fail(id, e);
    }
  }

  /** Append closed turn n with commands c (an array, maybe empty). */
  appendTurn(id, n, c) {
    if (this.off.has(id)) return;
    try {
      let fd = this.fds.get(id);
      if (fd === undefined) {
        fd = fs.openSync(this.file(id, '.log'), 'a', 0o600);
        this.fds.set(id, fd);
        this.sizes.set(id, fs.fstatSync(fd).size);
      }
      const buf = Buffer.from(`${JSON.stringify(c.length ? [n, c] : [n])}\n`);
      const size = this.sizes.get(id) + buf.length;
      if (size > this.maxLog) throw new Error(`its log would pass ${this.maxLog} bytes`);
      const w = fs.writeSync(fd, buf);
      this.sizes.set(id, this.sizes.get(id) + w);
      if (w !== buf.length) throw new Error(`short write (${w} of ${buf.length} bytes)`);
    } catch (e) {
      this.fail(id, e);
    }
  }

  /** Forget room `id`: close and delete its files. */
  remove(id) {
    this.deleteFiles(id);
    this.off.delete(id);
  }

  deleteFiles(id) {
    this.closeLog(id);
    this.sizes.delete(id);
    for (const ext of ['.json', '.log', '.json.tmp']) this.unlink(this.file(id, ext));
  }

  closeLog(id) {
    const fd = this.fds.get(id);
    if (fd === undefined) return;
    this.fds.delete(id);
    try {
      fs.closeSync(fd);
    } catch {
      /* already closed */
    }
  }

  close() {
    for (const id of [...this.fds.keys()]) this.closeLog(id);
  }

  unlink(f) {
    try {
      fs.unlinkSync(f);
    } catch {
      /* not there */
    }
  }

  /**
   * A write for room `id` failed: drop the room from the store for good (its files go, nothing more is written), so a
   * restart cannot restore it with a gap or a torn line, behind the turns its players already ran.
   */
  fail(id, e) {
    if (this.off.has(id)) return;
    this.off.add(id);
    this.deleteFiles(id);
    this.log(`rift: room ${id}: cannot keep it on disk (${e.message}); it goes on in memory only and ends with a restart`);
  }
}
