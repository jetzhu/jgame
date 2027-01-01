// The SSH connection to a machine that runs the site's local AI: its settings, checked the same way on the admin page
// and the server, and the setup script the admin runs on that machine. Shared by the server, the admin page and
// scripts/admin.mjs (no Node or browser APIs here).

export const SSH_DEFAULT = { host: '', port: 22, user: '', target: '127.0.0.1:8001', local_port: 18001, path: '/v1' };

const HOST = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const IPV6 = /^[0-9a-fA-F:]{2,39}$/;
const USER = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/;
const PATH = /^\/[A-Za-z0-9._~/-]{0,100}$/;
const int = (v, lo, hi) => (Number.isInteger(Number(v)) && Number(v) >= lo && Number(v) <= hi ? Number(v) : null);
export const validHost = (h) => typeof h === 'string' && !h.startsWith('-') && (HOST.test(h) || (h.includes(':') && IPV6.test(h)));

/** The target on the AI machine, "host:port" (IPv6 as [addr]:port) → {host, port} or null. */
export function splitTarget(t) {
  const m = /^(?:\[([0-9a-fA-F:]+)\]|([A-Za-z0-9.-]+)):(\d{1,5})$/.exec(String(t || '').trim());
  if (!m) return null;
  const host = m[1] || m[2];
  const port = int(m[3], 1, 65535);
  return port && validHost(host) ? { host, port } : null;
}

/** Check SSH settings; throws Error('bad_provider: ssh_<field>'). */
export function cleanSsh(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const bad = (f) => new Error(`bad_provider: ssh_${f}`);
  const host = String(r.host ?? '').trim();
  if (!validHost(host)) throw bad('host');
  const port = int(r.port ?? 22, 1, 65535);
  if (!port) throw bad('port');
  const user = String(r.user ?? '').trim();
  if (!USER.test(user)) throw bad('user');
  const target = String(r.target ?? SSH_DEFAULT.target).trim();
  if (!splitTarget(target)) throw bad('target');
  const local_port = int(r.local_port ?? SSH_DEFAULT.local_port, 1024, 65535);
  if (!local_port) throw bad('local_port');
  const path = String(r.path ?? SSH_DEFAULT.path).trim() || '/v1';
  if (!PATH.test(path)) throw bad('path');
  return { host, port, user, target, local_port, path };
}

/** The address jcode's server uses while the tunnel is up. */
export const tunnelUrl = (ssh) => `http://127.0.0.1:${ssh.local_port}${ssh.path}`;

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/**
 * A script for the AI machine, run as the account jcode signs in to: it allows jcode's key to forward to the AI's
 * port only (no shell, no other ports), checks the AI answers there, and prints the machine's SSH fingerprints to
 * compare with the admin page. Safe to run again.
 */
export function setupScript({ publicKey, target = SSH_DEFAULT.target, path = SSH_DEFAULT.path, user = '' }) {
  const key = String(publicKey || '').trim();
  if (!/^ssh-ed25519 [A-Za-z0-9+/=]{60,100}( [^\n'"]{0,100})?$/.test(key)) throw new Error('bad_key');
  const t = splitTarget(target);
  if (!t) throw new Error('bad_target');
  if (!PATH.test(path)) throw new Error('bad_path');
  if (user && !USER.test(user)) throw new Error('bad_user');
  const body = key.split(' ')[1];
  return `#!/bin/sh
# jcode: let jcode's server reach the AI at ${target} on this machine through SSH, and nothing else.
# Run it on this machine${user ? ` as ${user}` : ''} (the account jcode signs in to). Safe to run again.
set -eu
KEY=${shq(key)}
TARGET=${shq(target)}
APIPATH=${shq(path)}
umask 077
mkdir -p "$HOME/.ssh"
touch "$HOME/.ssh/authorized_keys"
chmod 700 "$HOME/.ssh"
chmod 600 "$HOME/.ssh/authorized_keys"
# replace an earlier line for this key, then allow it to forward to $TARGET only: no commands (command=/bin/false;
# forwarding asks for none), no pty or agent (restrict), and no listening ports here (permitlisten on port 1, which
# nothing may bind). permitlisten needs OpenSSH 7.8 or later.
grep -vF ${shq(body)} "$HOME/.ssh/authorized_keys" > "$HOME/.ssh/authorized_keys.jcode" || true
printf 'restrict,port-forwarding,permitopen="%s",permitlisten="127.0.0.1:1",command="/bin/false" %s\\n' "$TARGET" "$KEY" >> "$HOME/.ssh/authorized_keys.jcode"
mv "$HOME/.ssh/authorized_keys.jcode" "$HOME/.ssh/authorized_keys"
echo "OK: jcode's key may only forward to $TARGET (no commands, no other ports)."
if command -v curl >/dev/null 2>&1; then
  if curl -fsS -m 5 "http://$TARGET$APIPATH/models" >/dev/null 2>&1; then
    echo "OK: the AI answers at http://$TARGET"
  else
    echo "CHECK: nothing answers at http://$TARGET$APIPATH/models. Is the AI running on that port?"
  fi
fi
echo "This machine's SSH fingerprints (compare with the jcode page before trusting it):"
for f in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
  [ -r "$f" ] && ssh-keygen -lf "$f"
done
echo "Recommended: run the AI so it listens on 127.0.0.1 only (vLLM: --host 127.0.0.1), and with an API key."
`;
}
