// phone-relay/server.js — WebSocket -> TCP relay, NOL dependency (node bawaan saja).
// Buat HP Android (Debian/AndroidVPS) jadi relay cadangan 6 situs:
//   VM edge-relay.js --wss--> hostname tunnel HP --> server ini --> region1/2:7844
// HP di LAN tidak punya IP publik, jadi server ini diekspos keluar pakai
// cloudflared di HP yang sama (quick tunnel buat tes, named tunnel buat permanen).
// Hanya host edge Cloudflare yang diizinkan (bukan open relay).
// Token opsional: RELAY_TOKEN=xxx -> path wajib /relay/xxx (edge-relay.js
// menambahkan ?host=...&port=7844 di belakang, jadi token ditaruh di path).
// Jalankan: PORT=10001 node server.js
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');

const ALLOWED = new Set([
  'region1.v2.argotunnel.com',
  'region2.v2.argotunnel.com',
]);
if (process.env.ALLOW_TEST_HOST) ALLOWED.add(process.env.ALLOW_TEST_HOST); // khusus tes lokal
const PORT = Number(process.env.PORT || '10001');
const TOKEN = process.env.RELAY_TOKEN || 'eyJhIjoiODgyZjhkNmQwMDZlZTk2NWU5ZWZhODgwOWJhODRiN2IiLCJ0IjoiMmYyYWYzZTAtMjAxYy00ZWUxLThiNGYtZjhlMjJjNGQzMmM5IiwicyI6IllUbG1OakE1WWpRdFpXRTFZaTAwTmpBekxUZzROREF0TlRJMFpXVXpOek01TkRSaU56QXlZbVE1T0RrdE9HWmxOUzAwWVRJeUxUbGtNbUl0TW1GbFpUWm1aVGt4TUROaiJ9';
const MAX_CONN = Number(process.env.RELAY_MAX_CONN || '32');
let activeConn = 0;
const upgradeHits = new Map(); // ip -> [timestamps], rate limit upgrade
function rateOk(ip) {
  const now = Date.now();
  const arr = (upgradeHits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now); upgradeHits.set(ip, arr);
  return arr.length <= 60;
}

function pathOk(p) {
  return TOKEN ? p === `/relay/${TOKEN}` : p === '/relay';
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'x'}`);
  if (url.pathname === '/' || url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'rzgans-phone-relay', activeConn, token: !!TOKEN }));
    return;
  }
  if (url.pathname === '/test') {
    const host = url.searchParams.get('host') || '';
    const port = Number(url.searchParams.get('port') || '7844');
    if (!ALLOWED.has(host)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'host not allowed' }));
      return;
    }
    const sock = net.connect(port, host);
    const timer = setTimeout(() => sock.destroy(), 15000);
    sock.once('connect', () => {
      clearTimeout(timer); sock.destroy();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, host, port }));
    });
    sock.once('error', (e) => {
      clearTimeout(timer);
      if (!res.headersSent) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, host, port, error: String((e && e.message) || e) }));
      }
    });
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('rzgans-phone-relay: /relay via WebSocket, /test?host=region1.v2.argotunnel.com&port=7844');
});

// --- WebSocket server minimal (RFC6455): handshake, frame biner/teks,
// fragmentasi, ping/pong, close. Cukup untuk relay byte-per-byte. ---
function wsAccept(key) {
  return crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
}
function wsFrame(opcode, payload) {
  const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.from([0x80 | opcode, len]); }
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, payload]);
}

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, `http://${req.headers.host || 'x'}`);
  const host = url.searchParams.get('host') || '';
  const port = Number(url.searchParams.get('port') || '7844');
  const key = req.headers['sec-websocket-key'];
  if (!pathOk(url.pathname) || !ALLOWED.has(host) || !key) { socket.destroy(); return; }
  if (activeConn >= MAX_CONN || !rateOk(req.socket.remoteAddress || '?')) { socket.destroy(); return; }
  activeConn++;
  socket.on('close', () => { activeConn--; });
  console.log(`relay conn -> ${host}:${port} (active ${activeConn})`);
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${wsAccept(key)}\r\n\r\n`);

  const tcp = net.connect(port, host);
  let tcpReady = false;
  const pending = [];
  tcp.once('connect', () => {
    tcpReady = true;
    for (const b of pending) tcp.write(b);
    pending.length = 0;
  });
  tcp.on('data', (chunk) => { try { socket.write(wsFrame(0x2, chunk)); } catch {} });
  tcp.on('close', () => { try { socket.end(wsFrame(0x8, Buffer.alloc(0))); } catch {} });
  tcp.on('error', () => { try { socket.destroy(); } catch {} });

  let buf = Buffer.alloc(0);
  let frags = [];
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (buf.length < off + 2) return; len = buf.readUInt16BE(off); off += 2; }
      else if (len === 127) { if (buf.length < off + 8) return; len = Number(buf.readBigUInt64BE(off)); off += 8; }
      let mask = null;
      if (masked) { if (buf.length < off + 4) return; mask = buf.subarray(off, off + 4); off += 4; }
      if (buf.length < off + len) return;
      let payload = Buffer.from(buf.subarray(off, off + len));
      buf = buf.subarray(off + len);
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      if (opcode === 0x8) { tcp.destroy(); try { socket.end(wsFrame(0x8, Buffer.alloc(0))); } catch {} return; }
      if (opcode === 0x9) { try { socket.write(wsFrame(0xa, payload)); } catch {} continue; }
      if (opcode === 0xa) continue;
      if (opcode === 0x0 || opcode === 0x1 || opcode === 0x2) {
        frags.push(payload);
        if (fin) {
          const msg = Buffer.concat(frags); frags = [];
          if (tcpReady) tcp.write(msg); else pending.push(msg);
        }
      }
    }
  });
  socket.on('close', () => tcp.destroy());
  socket.on('error', () => tcp.destroy());
  // Ping berkala: jaga WS tetap hidup lewat tunnel/proxy yang memutus idle.
  const ping = setInterval(() => { try { socket.write(wsFrame(0x9, Buffer.alloc(0))); } catch {} }, 30000);
  socket.on('close', () => clearInterval(ping));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`rzgans-phone-relay listening on 127.0.0.1:${PORT}${TOKEN ? ' (token on)' : ''}`);
});
