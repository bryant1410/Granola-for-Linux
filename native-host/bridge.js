'use strict';
// Linux stand-in for chrome-extension-host, the Go binary Granola ships for
// macOS in Resources/native-host/. Granola's Chrome extension starts it through
// native messaging (host name com.granola.app). It only relays messages:
//
//   Chrome <-> host   4-byte little-endian length, then UTF-8 JSON (stdin/stdout)
//   host <-> app      one JSON message per line, over the Unix socket Granola
//                     listens on: /tmp/granola-chrome-extension-<id>.sock, where
//                     <id> is the first 12 hex digits of sha256($HOME)
//
// It reads no files, opens no network connections, and starts no processes.
// Ported from tirtha4/Granola-for-Linux#5 by Kieran (TigerWolf), updated for
// Granola 7.891's host name and socket path.

const crypto = require('crypto');
const net = require('net');
const os = require('os');

const TO_APP_MAX = 64 * 1024 * 1024; // Chrome's limit for extension -> host
const TO_CHROME_MAX = 1024 * 1024;   // Chrome's limit for host -> extension
const RETRY_MS = 1500;

function socketPath(home = os.homedir()) {
  const id = crypto.createHash('sha256').update(home).digest('hex').slice(0, 12);
  return `/tmp/granola-chrome-extension-${id}.sock`;
}

function frame(json) {
  const body = Buffer.from(json, 'utf8');
  const out = Buffer.alloc(4 + body.length);
  out.writeUInt32LE(body.length, 0);
  body.copy(out, 4);
  return out;
}

// Splits Chrome's length-prefixed stream into messages. Throws on a frame
// longer than Chrome allows: the stream is then corrupt.
function chromeReader(onMessage) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 4) {
      const len = buf.readUInt32LE(0);
      if (len > TO_APP_MAX) throw new Error(`invalid frame length ${len}`);
      if (buf.length < 4 + len) break;
      onMessage(buf.subarray(4, 4 + len).toString('utf8'));
      buf = buf.subarray(4 + len);
    }
  };
}

function lineReader(onLine) {
  let buf = '';
  return (chunk) => {
    buf += chunk.toString('utf8');
    let n;
    while ((n = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, n);
      buf = buf.slice(n + 1);
      if (line.trim()) onLine(line);
    }
  };
}

function run({ stdin = process.stdin, stdout = process.stdout, path = socketPath(), log = (m) => process.stderr.write(`chrome-extension-host: ${m}\n`) } = {}) {
  let sock = null;
  let queue = []; // lines for the app, held until the socket connects

  const toChrome = lineReader((line) => {
    if (Buffer.byteLength(line) > TO_CHROME_MAX) return log('dropped a message over 1 MiB from the app');
    stdout.write(frame(line));
  });

  function connect() {
    const s = net.createConnection(path);
    s.on('connect', () => {
      sock = s;
      for (const line of queue) s.write(line);
      queue = [];
    });
    s.on('data', toChrome);
    s.on('error', () => {});
    // Granola is not running yet, or restarted: try again.
    s.on('close', () => {
      if (sock === s) sock = null;
      setTimeout(connect, RETRY_MS).unref();
    });
  }
  connect();

  const fromChrome = chromeReader((json) => {
    let line;
    // Re-serialize so the message is one line, as the app's reader expects.
    try { line = JSON.stringify(JSON.parse(json)) + '\n'; } catch { return log('dropped a message that is not JSON'); }
    if (sock) sock.write(line); else queue.push(line);
  });
  stdin.on('data', (chunk) => {
    try { fromChrome(chunk); } catch (e) { log(e.message); process.exit(1); }
  });
  // Chrome closes stdin when the extension disconnects.
  stdin.on('end', () => process.exit(0));
}

module.exports = { socketPath, frame, chromeReader, lineReader, run };

if (require.main === module) run();
