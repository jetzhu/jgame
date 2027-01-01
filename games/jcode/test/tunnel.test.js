// The site's local AI through SSH: settings are checked strictly (they become ssh arguments), the setup script allows
// jcode's key for one forward only, a host key is trusted only after the admin compared it, the tunnel is started,
// watched and restarted, and the admin page's routes need the admin and "confirm it's you".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cleanSsh, setupScript, splitTarget, tunnelUrl } from '../src/shared/ssh.js';
import { createTunnels, sshProblem } from '../src/server/ai/tunnel.js';
import { cleanProvider, cleanSettings, cleanFamily, createTutor, DEFAULT_SETTINGS } from '../src/server/ai/tutor.js';
import { Store } from '../src/server/store.js';
import { Secrets } from '../src/server/ai/secrets.js';
import { loadContent } from '../src/content/load.js';
import { compile } from '../src/content/validate.js';
import { tempDir } from './support/cleanup.mjs';
import { startServer, makeClient, adminCli } from './helpers.js';

const KEY = `ssh-ed25519 ${'A'.repeat(68)} jcode-tunnel@test`;
const haveSshKeygen = (() => {
  try {
    execFileSync('ssh-keygen', ['-?'], { stdio: 'ignore' });
    return true;
  } catch (e) {
    return e.status !== undefined && e.code !== 'ENOENT';
  }
})();

test('SSH settings: strict, since they become ssh arguments', () => {
  const ok = cleanSsh({ host: '10.0.0.7', user: 'llm' });
  assert.deepEqual(ok, { host: '10.0.0.7', port: 22, user: 'llm', target: '127.0.0.1:8001', local_port: 18001, path: '/v1' });
  assert.equal(tunnelUrl(ok), 'http://127.0.0.1:18001/v1');
  assert.equal(cleanSsh({ host: 'gpu.example.lan', user: 'a.b-c', port: 2222, target: 'localhost:11434' }).port, 2222);
  for (const [bad, field] of [
    [{ host: '-oProxyCommand=touch /tmp/x', user: 'u' }, 'host'],
    [{ host: 'a b', user: 'u' }, 'host'],
    [{ host: 'h', user: '-l' }, 'user'],
    [{ host: 'h', user: 'u s' }, 'user'],
    [{ host: 'h', user: 'u', port: 0 }, 'port'],
    [{ host: 'h', user: 'u', target: '127.0.0.1' }, 'target'],
    [{ host: 'h', user: 'u', target: '127.0.0.1:8001 -R' }, 'target'],
    [{ host: 'h', user: 'u', local_port: 80 }, 'local_port'],
    [{ host: 'h', user: 'u', path: 'v1' }, 'path'],
  ])
    assert.throws(() => cleanSsh(bad), new RegExp(`ssh_${field}$`), JSON.stringify(bad));
  assert.deepEqual(splitTarget('[::1]:8001'), { host: '::1', port: 8001 });
});

test('the setup script allows the key for the one forward only, and is safe to run again', () => {
  const s = setupScript({ publicKey: KEY, target: '127.0.0.1:8001', user: 'llm' });
  assert.match(s, /restrict,port-forwarding,permitopen="%s",permitlisten="127\.0\.0\.1:1",command="\/bin\/false"/);
  assert.match(s, /TARGET='127\.0\.0\.1:8001'/);
  assert.ok(s.includes(`KEY='${KEY}'`));
  assert.match(s, /grep -vF/, 'an earlier line for the key is replaced');
  assert.throws(() => setupScript({ publicKey: "ssh-ed25519 AAAA'; rm -rf ~ '", target: '127.0.0.1:8001' }), /bad_key/);
  assert.throws(() => setupScript({ publicKey: KEY, target: 'x' }), /bad_target/);
  assert.throws(() => setupScript({ publicKey: KEY, path: '/v1$(touch /tmp/x)' }), /bad_path/);
  assert.throws(() => setupScript({ publicKey: KEY, user: 'a;b' }), /bad_user/);
  // it runs: a temporary HOME, twice, and the key ends up there once with its limits
  const home = tempDir('sshscript');
  try {
    for (let i = 0; i < 2; i++) execFileSync('sh', ['-c', s], { env: { ...process.env, HOME: home, PATH: process.env.PATH }, stdio: 'pipe' });
    const auth = fs.readFileSync(path.join(home, '.ssh', 'authorized_keys'), 'utf8').trim().split('\n');
    assert.deepEqual(auth, [`restrict,port-forwarding,permitopen="127.0.0.1:8001",permitlisten="127.0.0.1:1",command="/bin/false" ${KEY}`]);
    assert.equal(fs.statSync(path.join(home, '.ssh', 'authorized_keys')).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('ssh errors in words', () => {
  assert.equal(sshProblem('llm@10.0.0.7: Permission denied (publickey).'), 'key_refused');
  assert.equal(sshProblem('Host key verification failed.'), 'host_key_changed');
  assert.equal(sshProblem('ssh: connect to host 10.0.0.7 port 22: Connection refused'), 'ssh_refused');
  assert.equal(sshProblem('ssh: connect to host 10.0.0.7 port 22: Connection timed out'), 'ssh_unreachable');
  assert.equal(sshProblem('bind [127.0.0.1]:18001: Address already in use\nchannel_setup_fwd_listener_tcpip: cannot listen to port: 18001'), 'local_port_busy');
  assert.equal(sshProblem("Could not create directory '/home/x/.ssh'.\nsomething else"), 'something else');
});

/** A pretend ssh process. */
function fakeChild() {
  const c = new EventEmitter();
  c.stderr = new EventEmitter();
  c.killed = false;
  c.kill = () => {
    c.killed = true;
    c.emit('exit', null, 'SIGTERM');
  };
  return c;
}

test('tunnels: need the key and a trusted host; up when the local end answers; restarted after a failure; stopped when no longer wanted', async () => {
  const dir = tempDir('tunnels');
  const spawned = [];
  let open = false;
  const tunnels = createTunnels({
    dir,
    log: {},
    spawn: (cmd, args) => {
      const c = fakeChild();
      spawned.push({ cmd, args, c });
      return c;
    },
    connectCheck: async () => open,
  });
  try {
    const cfg = cleanSsh({ host: '10.0.0.7', user: 'llm' });
    tunnels.sync({ fallback: cfg });
    assert.deepEqual(tunnels.status('fallback').error, 'no_key');
    assert.equal(spawned.length, 0);
    tunnels.sync({});
    // a key and a trusted host key (written by hand here)
    fs.mkdirSync(path.join(dir, 'ssh'), { recursive: true });
    fs.writeFileSync(tunnels.keyFile, 'private');
    tunnels.sync({ fallback: cfg });
    assert.equal(tunnels.status('fallback').error, 'host_not_trusted');
    // trusted meanwhile (by admin.mjs, another process): the next sync tries again
    fs.writeFileSync(tunnels.knownFile, '10.0.0.7 ssh-ed25519 AAAAC3Nza\n');
    tunnels.sync({ fallback: cfg });
    assert.equal(spawned.length, 1);
    const a = spawned[0].args;
    assert.equal(spawned[0].cmd, 'ssh');
    assert.deepEqual(a.slice(-2), ['--', '10.0.0.7'], 'the host comes after --');
    assert.ok(a.includes('127.0.0.1:18001:127.0.0.1:8001'));
    assert.ok(a.includes('StrictHostKeyChecking=yes') && a.includes('BatchMode=yes') && a.includes('ExitOnForwardFailure=yes'));
    assert.equal(tunnels.status('fallback').state, 'connecting');
    open = true;
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(tunnels.status('fallback').state, 'up');
    // it drops: down with the reason, and started again after a short wait
    spawned[0].c.stderr.emit('data', 'llm@10.0.0.7: Permission denied (publickey).\n');
    spawned[0].c.emit('exit', 255);
    assert.deepEqual([tunnels.status('fallback').state, tunnels.status('fallback').error], ['down', 'key_refused']);
    await new Promise((r) => setTimeout(r, 2300));
    assert.equal(spawned.length, 2, 'restarted');
    // the same settings: left running; changed settings: restarted; none: stopped
    tunnels.sync({ fallback: cfg });
    assert.equal(spawned.length, 2);
    tunnels.sync({ fallback: { ...cfg, target: '127.0.0.1:8000' } });
    assert.equal(spawned[1].c.killed, true);
    assert.equal(spawned.length, 3);
    tunnels.sync({});
    assert.equal(spawned[2].c.killed, true);
    assert.equal(tunnels.status('fallback'), null);
  } finally {
    tunnels.stopAll();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an ssh that can't be started is reported and tried again later, not left connecting", async () => {
  const dir = tempDir('tunnels');
  let n = 0;
  const tunnels = createTunnels({
    dir,
    log: {},
    spawn: () => {
      n++;
      const c = fakeChild();
      setImmediate(() => c.emit('error', Object.assign(new Error('spawn ssh ENOENT'), { code: 'ENOENT' })));
      return c;
    },
    connectCheck: async () => false,
  });
  try {
    fs.mkdirSync(path.join(dir, 'ssh'), { recursive: true });
    fs.writeFileSync(tunnels.keyFile, 'private');
    fs.writeFileSync(tunnels.knownFile, '10.0.0.7 ssh-ed25519 AAAAC3Nza\n');
    tunnels.sync({ primary: cleanSsh({ host: '10.0.0.7', user: 'llm' }) });
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual([tunnels.status('primary').state, tunnels.status('primary').error], ['down', 'spawn ssh ENOENT']);
    assert.equal(n, 1);
  } finally {
    tunnels.stopAll();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('trusting a host: scanned again on the server, and only the fingerprint the admin compared is accepted', async () => {
  const dir = tempDir('tunnels');
  const exec = async (cmd, args, { input } = {}) => {
    if (cmd === 'ssh-keyscan') return `# 10.0.0.7:2222 SSH-2.0\n[10.0.0.7]:2222 ssh-ed25519 AAAAC3NzaED\n[10.0.0.7]:2222 ecdsa-sha2-nistp256 AAAAE2VjZ\n`;
    if (cmd === 'ssh-keygen') return `256 ${input.includes('ed25519') ? 'SHA256:ed' : 'SHA256:ec'} no comment (X)\n`;
    throw new Error(cmd);
  };
  const tunnels = createTunnels({ dir, exec, log: {} });
  try {
    const keys = await tunnels.scanHost('10.0.0.7', 2222);
    assert.deepEqual(
      keys.map((k) => [k.type, k.fingerprint]),
      [
        ['ssh-ed25519', 'SHA256:ed'],
        ['ecdsa-sha2-nistp256', 'SHA256:ec'],
      ],
    );
    await assert.rejects(tunnels.scanHost('-oProxyCommand=x', 22), /ssh_host/);
    await assert.rejects(tunnels.trustHost('10.0.0.7', 2222, 'SHA256:other'), /fingerprint_changed/);
    assert.equal(tunnels.trusted('10.0.0.7', 2222), false);
    await tunnels.trustHost('10.0.0.7', 2222, 'SHA256:ed');
    assert.equal(tunnels.trusted('10.0.0.7', 2222), true);
    assert.equal(tunnels.trusted('10.0.0.7', 22), false, 'another port is another host');
    assert.equal(fs.readFileSync(tunnels.knownFile, 'utf8'), '[10.0.0.7]:2222 ssh-ed25519 AAAAC3NzaED\n', 'only the key that was compared');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('providers: through SSH for the site only; its address is the tunnel; a test explains a tunnel that is not up', async () => {
  const p = cleanProvider({ kind: 'openai', model: 'm', via: 'ssh', ssh: { host: '10.0.0.7', user: 'llm' }, local: true });
  assert.equal(p.base_url, 'http://127.0.0.1:18001/v1');
  assert.equal(p.via, 'ssh');
  assert.equal(cleanProvider({ kind: 'openai', model: 'm', base_url: 'http://10.0.0.7:8001/v1', local: true }).via, 'url');
  assert.throws(() => cleanProvider({ kind: 'openai', model: 'm', via: 'ssh', ssh: { host: 'h' } }), /ssh_user/);
  // two tunnels can't share the local port
  const both = { kind: 'openai', model: 'm', via: 'ssh', ssh: { host: '10.0.0.7', user: 'llm' }, local: true };
  assert.throws(() => cleanSettings({ primary: both, fallback: both }), /ssh_local_port/);
  assert.equal(cleanSettings({ primary: both, fallback: { ...both, ssh: { ...both.ssh, local_port: 18002 } } }).fallback.base_url, 'http://127.0.0.1:18002/v1');
  // a family's own provider is never SSH
  assert.throws(() => cleanFamily({ mode: 'own', own: { kind: 'openai', model: 'm', via: 'ssh', ssh: { host: '10.0.0.7', user: 'llm' } } }), /base_url/);

  const dir = tempDir('tunnel-tutor');
  const store = new Store(dir, compile(loadContent()));
  const states = {};
  const fake = { sync: (w) => Object.assign(states, { wanted: w }), status: (slot) => states[slot] || null, trusted: () => true, publicKey: () => KEY };
  try {
    store.setSetting('ai', { ...DEFAULT_SETTINGS, fallback: p });
    const tutor = createTutor({ store, secrets: new Secrets(null), tunnels: fake });
    assert.deepEqual(Object.keys(states.wanted), ['fallback'], 'started for the saved setting');
    assert.equal((await tutor.test({ ...p, ssh: { ...p.ssh, target: '127.0.0.1:9' } })).error, 'tunnel_unsaved');
    states.fallback = { state: 'down', error: 'key_refused' };
    assert.deepEqual(await tutor.test(p), { ok: false, error: 'tunnel_down', detail: 'key_refused', latency_ms: 0 });
    const shown = tutor.publicSettings();
    assert.equal(shown.fallback.tunnel.state, 'down');
    assert.equal(shown.ssh_key, KEY);
    tutor.save({ ...DEFAULT_SETTINGS, fallback: { kind: 'none' } });
    assert.deepEqual(states.wanted, {}, 'stopped when no longer chosen');
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('over HTTP: the key and host routes need the admin and "confirm it\'s you"', { skip: !haveSshKeygen && 'no ssh-keygen here' }, async () => {
  const srv = await startServer({ JCODE_AI_MOCK: '1' });
  try {
    const admin = makeClient(srv.base);
    const tok = adminCli(srv.data, 'setup').match(/#\/invite\/([\w-]+)/)[1];
    await admin.post(`/api/invite/${tok}`, { family_name: 'A', username: 'admin1', password: 'correct horse' });
    const mom = makeClient(srv.base);
    const inv = adminCli(srv.data, 'invite').match(/#\/invite\/([\w-]+)/)[1];
    await mom.post(`/api/invite/${inv}`, { family_name: 'B', username: 'mom1', password: 'battery staple' });
    await mom.post('/api/me/sudo', { password: 'battery staple' });
    assert.equal((await mom.post('/api/admin/ai/ssh/key')).error, 'admins_only');
    assert.equal((await admin.post('/api/admin/ai/ssh/key')).error, 'sudo_required');
    await admin.post('/api/me/sudo', { password: 'correct horse' });
    const { public_key } = await admin.post('/api/admin/ai/ssh/key');
    assert.match(public_key, /^ssh-ed25519 \S+ jcode-tunnel@/);
    assert.equal((await admin.post('/api/admin/ai/ssh/key')).public_key, public_key, 'made once');
    assert.equal(fs.statSync(path.join(srv.data, 'ssh', 'id_ed25519')).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.join(srv.data, 'ssh')).mode & 0o777, 0o700);
    assert.equal((await admin.get('/api/admin/ai')).settings.ssh_key, public_key);
    assert.doesNotMatch(JSON.stringify(await admin.get('/api/admin/ai')), /PRIVATE KEY/);
    assert.equal((await admin.post('/api/admin/ai/ssh/scan', { host: '-oProxyCommand=x', port: 22 })).error, 'bad_provider');
    // saving SSH settings: the tunnel is reported (down here: the host isn't trusted)
    const saved = await admin.put('/api/admin/ai', { ...DEFAULT_SETTINGS, fallback: { kind: 'openai', model: 'm', via: 'ssh', ssh: { host: '10.0.0.7', user: 'llm' }, local: true } });
    assert.equal(saved.settings.fallback.base_url, 'http://127.0.0.1:18001/v1');
    assert.deepEqual([saved.settings.fallback.tunnel.state, saved.settings.fallback.tunnel.error], ['down', 'host_not_trusted']);
    assert.equal((await admin.post('/api/admin/ai/test', { provider: saved.settings.fallback })).error, 'tunnel_down');
  } finally {
    srv.stop();
  }
});
