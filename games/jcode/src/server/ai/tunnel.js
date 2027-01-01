// SSH tunnels for the site's local AI. When the admin picks "through SSH" for a provider, jcode's server keeps
// `ssh -N -L 127.0.0.1:<local_port>:<target>` running to the machine with the AI, and talks to the AI at
// http://127.0.0.1:<local_port>. The traffic is encrypted all the way, and the AI can listen on that machine's
// localhost only. jcode's key pair and the trusted host keys live in $JCODE_DATA/ssh (mode 700), apart from the
// backups; the key is allowed on the AI machine for this one forward only (see setupScript in ../../shared/ssh.js).
import { spawn as spawnChild, execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { cleanSsh } from '../../shared/ssh.js';

const RESTART_MIN = 2000;
const RESTART_MAX = 60000;
const STABLE_MS = 60000; // up this long: the next failure restarts quickly again
const UP_TIMEOUT = 20000;

const run = (cmd, args, { input, timeout = 15000 } = {}) =>
  new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 1 << 20 }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(String(stdout))));
    if (input != null) child.stdin.end(input);
  });

/** known_hosts spells a host on another port as [host]:port. */
const hostKeyName = (host, port) => (Number(port) === 22 ? host : `[${host}]:${port}`);

/** What went wrong, as a code the admin page has words for, or ssh's own last line. */
export function sshProblem(text) {
  const t = String(text);
  if (/Permission denied/i.test(t)) return 'key_refused';
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED|No (ED25519|ECDSA|RSA)? ?host key is known/i.test(t)) return 'host_key_changed';
  if (/Connection refused/i.test(t)) return 'ssh_refused';
  if (/timed out|No route to host|Network is unreachable|Could not resolve hostname/i.test(t)) return 'ssh_unreachable';
  if (/Address already in use|cannot listen to port|Could not request local forwarding/i.test(t)) return 'local_port_busy';
  return lastProblem(t);
}

/** The last line ssh wrote that says something (not the read-only home warnings). */
function lastProblem(text) {
  const lines = String(text)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/Could not create directory|Failed to add the host|^Warning: Permanently added/.test(l));
  return (lines.at(-1) || '').slice(0, 200);
}

export function createTunnels({ dir, spawn = spawnChild, exec = run, now = Date.now, log = console, connectCheck = tcpOpen } = {}) {
  const sshDir = path.join(dir, 'ssh');
  const keyFile = path.join(sshDir, 'id_ed25519');
  const knownFile = path.join(sshDir, 'known_hosts');
  const tunnels = new Map(); // slot → {cfg, key, child, state, error, since, attempts, timer, stopped}

  const ensureDir = () => {
    fs.mkdirSync(sshDir, { recursive: true, mode: 0o700 });
    fs.chmodSync(sshDir, 0o700);
  };

  function publicKey() {
    try {
      return fs.readFileSync(`${keyFile}.pub`, 'utf8').trim();
    } catch {
      return null;
    }
  }

  /** Make jcode's key pair once; returns the public key. */
  async function makeKey() {
    const have = publicKey();
    if (have && fs.existsSync(keyFile)) return have;
    ensureDir();
    await exec('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `jcode-tunnel@${os.hostname()}`, '-f', keyFile]);
    fs.chmodSync(keyFile, 0o600);
    return publicKey();
  }

  /** The SSH server's host keys as offered now: [{type, fingerprint, line}]. */
  async function scanHost(host, port = 22) {
    const { host: h, port: p } = cleanSsh({ host, port, user: 'x' });
    let out;
    try {
      out = await exec('ssh-keyscan', ['-T', '8', '-p', String(p), '-t', 'ed25519,ecdsa,rsa', '--', h], { timeout: 20000 });
    } catch (e) {
      throw Object.assign(new Error('scan_failed'), { code: 'scan_failed', detail: lastProblem(e.stderr || e.message) });
    }
    const lines = out.split('\n').filter((l) => l && !l.startsWith('#'));
    const keys = [];
    for (const line of lines) {
      const parts = line.split(' ');
      if (parts.length < 3) continue;
      const fp = await exec('ssh-keygen', ['-l', '-f', '-'], { input: `${line}\n` }).catch(() => '');
      const fingerprint = (fp.split(' ')[1] || '').trim();
      if (fingerprint) keys.push({ type: parts[1], fingerprint, line });
    }
    if (!keys.length) throw Object.assign(new Error('scan_failed'), { code: 'scan_failed', detail: 'no host keys offered' });
    return keys;
  }

  function knownLines() {
    try {
      return fs.readFileSync(knownFile, 'utf8').split('\n').filter(Boolean);
    } catch {
      return [];
    }
  }

  /** Is a host key of this server trusted already? */
  const trusted = (host, port = 22) => knownLines().some((l) => l.split(' ')[0] === hostKeyName(host, port));

  /**
   * Trust the one host key whose fingerprint the admin compared: scanned again here (the page can't inject a key), and
   * only that key is written. ssh-keyscan checks no signatures and asks for each key type separately, so trusting
   * the other types offered would let someone answering one of those scans get their own key trusted.
   */
  async function trustHost(host, port, fingerprint) {
    const keys = await scanHost(host, port);
    const key = keys.find((k) => k.fingerprint === fingerprint);
    if (!key) throw Object.assign(new Error('fingerprint_changed'), { code: 'fingerprint_changed' });
    const name = hostKeyName(host, port);
    const keep = knownLines().filter((l) => l.split(' ')[0] !== name);
    const add = [`${name} ${key.line.split(' ').slice(1, 3).join(' ')}`];
    ensureDir();
    const tmp = `${knownFile}.tmp`;
    fs.writeFileSync(tmp, `${[...keep, ...add].join('\n')}\n`, { mode: 0o600 });
    fs.renameSync(tmp, knownFile);
    // a tunnel waiting on this host can try again now
    for (const t of tunnels.values()) if (t.cfg.host === host && t.cfg.port === Number(port) && !t.child) restartSoon(t, 0);
    return [key];
  }

  function args(cfg) {
    return [
      '-N', '-T', '-F', '/dev/null',
      '-i', keyFile,
      '-o', 'IdentitiesOnly=yes',
      '-o', 'BatchMode=yes',
      '-o', 'StrictHostKeyChecking=yes',
      '-o', `UserKnownHostsFile=${knownFile}`,
      '-o', 'GlobalKnownHostsFile=/dev/null',
      '-o', 'ExitOnForwardFailure=yes',
      '-o', 'ServerAliveInterval=20',
      '-o', 'ServerAliveCountMax=3',
      '-o', 'ConnectTimeout=10',
      '-L', `127.0.0.1:${cfg.local_port}:${cfg.target}`,
      '-p', String(cfg.port),
      '-l', cfg.user,
      '--', cfg.host,
    ];
  }

  function setState(t, state, error = null) {
    if (t.state !== state || t.error !== error) {
      t.state = state;
      t.error = error;
      t.since = now();
      log.log?.(`jcode: AI tunnel (${t.slot}) to ${t.cfg.user}@${t.cfg.host}: ${state}${error ? `: ${error}` : ''}`);
    }
  }

  function restartSoon(t, delay) {
    clearTimeout(t.timer);
    if (t.stopped) return;
    t.timer = setTimeout(() => {
      t.timer = null;
      start(t);
    }, delay);
    t.timer.unref?.();
  }

  function start(t) {
    if (t.stopped) return;
    if (t.child) {
      // never two ssh processes for one tunnel: the old one is dropped (its exit is ignored)
      const old = t.child;
      t.child = null;
      old.kill('SIGTERM');
    }
    if (!fs.existsSync(keyFile)) return setState(t, 'down', 'no_key');
    if (!trusted(t.cfg.host, t.cfg.port)) return setState(t, 'down', 'host_not_trusted');
    t.attempts++;
    const started = now();
    let stderr = '';
    let child;
    try {
      child = spawn('ssh', args(t.cfg), { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (e) {
      setState(t, 'down', String(e.message).slice(0, 200));
      return restartSoon(t, RESTART_MAX);
    }
    t.child = child;
    setState(t, 'connecting');
    child.stderr?.on('data', (d) => (stderr = (stderr + d).slice(-2000)));
    // 'exit', or 'error' alone when ssh couldn't be started at all (not found, not allowed)
    let ended = false;
    const onEnd = (e) => {
      if (e instanceof Error) stderr += `\n${e.message}`;
      if (ended) return;
      ended = true;
      if (t.child !== child) return;
      t.child = null;
      if (t.stopped) return;
      const up = now() - started;
      if (up >= STABLE_MS) t.attempts = 0;
      setState(t, 'down', sshProblem(stderr) || 'disconnected');
      restartSoon(t, Math.min(RESTART_MAX, RESTART_MIN * 2 ** Math.max(0, t.attempts - 1)));
    };
    child.on('exit', onEnd);
    child.on('error', onEnd);
    // up once the local end accepts connections (ssh binds it only after signing in, with ExitOnForwardFailure)
    const check = async () => {
      while (t.child === child && t.state === 'connecting' && now() - started < UP_TIMEOUT) {
        if (await connectCheck(t.cfg.local_port)) {
          if (t.child === child) setState(t, 'up');
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
      // stuck before signing in (the server takes the connection but never answers): start over
      if (t.child === child && t.state === 'connecting') {
        stderr += '\nConnection timed out while signing in';
        child.kill('SIGTERM');
      }
    };
    check();
  }

  function stop(slot) {
    const t = tunnels.get(slot);
    if (!t) return;
    t.stopped = true;
    clearTimeout(t.timer);
    if (t.child) t.child.kill('SIGTERM');
    t.child = null;
    tunnels.delete(slot);
  }

  /** Run exactly these tunnels: {slot: sshSettings}. A changed setting restarts its tunnel. */
  function sync(wanted) {
    for (const slot of [...tunnels.keys()]) {
      const w = wanted[slot];
      if (!w || JSON.stringify(w) !== tunnels.get(slot).key) stop(slot);
    }
    for (const [slot, cfg] of Object.entries(wanted)) {
      const have = tunnels.get(slot);
      if (have) {
        // waiting for a key or a trusted host (made meanwhile, maybe by admin.mjs): try again
        if (!have.child && !have.timer) start(have);
        continue;
      }
      const t = { slot, cfg, key: JSON.stringify(cfg), child: null, state: 'down', error: null, since: now(), attempts: 0, timer: null, stopped: false };
      tunnels.set(slot, t);
      start(t);
    }
  }

  const status = (slot) => {
    const t = tunnels.get(slot);
    return t ? { state: t.state, error: t.error, since: t.since } : null;
  };

  const stopAll = () => [...tunnels.keys()].forEach(stop);
  process.once('exit', stopAll);

  return { publicKey, makeKey, scanHost, trustHost, trusted, sync, status, stopAll, args, keyFile, knownFile };
}

/** Does something accept connections on this local port? */
export function tcpOpen(port, host = '127.0.0.1', timeout = 1000) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (ok) => {
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(timeout, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
