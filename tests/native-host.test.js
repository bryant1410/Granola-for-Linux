'use strict';
// node --test tests/
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const bridge = require('../native-host/bridge.js');
const BRIDGE = path.join(__dirname, '..', 'native-host', 'bridge.js');

function framed(obj) {
  return bridge.frame(JSON.stringify(obj));
}

// Collect length-prefixed messages from a stream.
function reader(stream) {
  const msgs = [];
  let waiters = [];
  stream.on('data', bridge.chromeReader((json) => {
    msgs.push(JSON.parse(json));
    waiters.forEach((w) => w());
    waiters = [];
  }));
  return async (n) => {
    while (msgs.length < n) await new Promise((r) => waiters.push(r));
    return msgs.slice(0, n);
  };
}

// A stand-in for Granola's socket, framed like its handleConnection: it sends
// a status line on connect and answers each line.
function fakeApp(sockPath) {
  const got = [];
  const server = net.createServer((c) => {
    c.write(JSON.stringify({ type: 'granola:status', connected: true }) + '\n');
    let buf = '';
    c.on('data', (d) => {
      buf += d;
      let n;
      while ((n = buf.indexOf('\n')) !== -1) {
        const msg = JSON.parse(buf.slice(0, n));
        buf = buf.slice(n + 1);
        got.push(msg);
        c.write(JSON.stringify({ type: 'echo', of: msg.type }) + '\n');
      }
    });
  });
  return new Promise((r) => server.listen(sockPath, () => r({ server, got })));
}

function sandboxHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'granola-host-'));
  const sock = bridge.socketPath(home);
  fs.rmSync(sock, { force: true });
  return { home, sock };
}

test('socket path matches Granola: sha256($HOME), first 12 hex digits', () => {
  const id = crypto.createHash('sha256').update('/home/me').digest('hex').slice(0, 12);
  assert.equal(bridge.socketPath('/home/me'), `/tmp/granola-chrome-extension-${id}.sock`);
});

test('Chrome frames are split however the bytes arrive', () => {
  const got = [];
  const read = bridge.chromeReader((m) => got.push(m));
  const bytes = Buffer.concat([framed({ a: 1 }), framed({ b: 'é' })]);
  for (const b of bytes) read(Buffer.from([b]));
  assert.deepEqual(got.map((m) => JSON.parse(m)), [{ a: 1 }, { b: 'é' }]);
  const bad = Buffer.alloc(4); bad.writeUInt32LE(64 * 1024 * 1024 + 1);
  assert.throws(() => read(bad), /invalid frame length/);
});

test('relays both ways, and queues messages sent before Granola is up', async (t) => {
  const { home, sock } = sandboxHome();
  const host = spawn(process.execPath, [BRIDGE], { env: { ...process.env, HOME: home }, stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => { host.kill(); fs.rmSync(sock, { force: true }); fs.rmSync(home, { recursive: true, force: true }); });
  const next = reader(host.stdout);

  // Sent while no socket exists yet: the host retries every 1.5 s.
  host.stdin.write(framed({ type: 'early' }));
  await new Promise((r) => setTimeout(r, 500));
  const { server, got } = await fakeApp(sock);
  t.after(() => server.close());

  host.stdin.write(framed({ type: 'hello', text: 'a\nb' }));
  const msgs = await next(3);
  assert.deepEqual(msgs, [
    { type: 'granola:status', connected: true },
    { type: 'echo', of: 'early' },
    { type: 'echo', of: 'hello' },
  ]);
  assert.deepEqual(got, [{ type: 'early' }, { type: 'hello', text: 'a\nb' }]);
});

test('exits when Chrome closes stdin', async (t) => {
  const { home } = sandboxHome();
  const host = spawn(process.execPath, [BRIDGE], { env: { ...process.env, HOME: home }, stdio: ['pipe', 'ignore', 'inherit'] });
  host.stdin.end();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const code = await new Promise((r) => host.on('exit', r));
  assert.equal(code, 0);
});
