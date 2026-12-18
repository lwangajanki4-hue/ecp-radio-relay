const assert = require('node:assert/strict');
const net = require('net');
const test = require('node:test');
const WebSocket = require('ws');

const { createServer, readConfig } = require('../server');

test('readConfig validates required settings', () => {
  assert.throws(
    () => readConfig({}),
    /Missing required environment variable: ICECAST_HOST/
  );
  assert.throws(
    () => readConfig({
      ICECAST_HOST: 'localhost',
      ICECAST_MOUNT: '/live',
      ICECAST_PASSWORD: 'password'
    }),
    /Missing required environment variable: RELAY_TOKEN/
  );
});

test('relay forwards binary audio to Icecast', async (t) => {
  let request = Buffer.alloc(0);
  let receivedAudio = Buffer.alloc(0);

  const icecast = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      request = Buffer.concat([request, chunk]);
      const separator = request.indexOf('\r\n\r\n');
      if (separator !== -1) {
        receivedAudio = request.subarray(separator + 4);
      }
    });
  });

  await new Promise((resolve) => icecast.listen(0, '127.0.0.1', resolve));
  t.after(() => icecast.close());
  const icecastPort = icecast.address().port;

  const relay = createServer({
    port: 0,
    icecastHost: '127.0.0.1',
    icecastPort,
    icecastMount: '/live',
    icecastPassword: 'test-password',
    icecastName: 'Test Radio',
    relayToken: 'relay-secret'
  });

  await new Promise((resolve) => relay.httpServer.listen(0, '127.0.0.1', resolve));
  t.after(() => relay.httpServer.close());
  t.after(() => relay.wss.close());

  const relayPort = relay.httpServer.address().port;
  const ws = new WebSocket(`ws://127.0.0.1:${relayPort}`);

  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  ws.send(JSON.stringify({ type: 'auth', token: 'relay-secret' }));
  ws.send(Buffer.from([1, 2, 3, 4]));
  await new Promise((resolve) => setTimeout(resolve, 50));
  ws.close();

  const requestText = request.toString();
  assert.match(requestText, /^SOURCE \/live HTTP\/1\.0/);
  assert.match(requestText, /Authorization: Basic /);
  assert.match(requestText, /Ice-Name: Test Radio/);
  assert.deepEqual(receivedAudio, Buffer.from([1, 2, 3, 4]));
});

test('relay rejects an invalid token before connecting to Icecast', async (t) => {
  const relay = createServer({
    port: 0,
    icecastHost: '127.0.0.1',
    icecastPort: 1,
    icecastMount: '/live',
    icecastPassword: 'test-password',
    relayToken: 'correct-token'
  });

  await new Promise((resolve) => relay.httpServer.listen(0, '127.0.0.1', resolve));
  t.after(() => relay.httpServer.close());
  t.after(() => relay.wss.close());

  const ws = new WebSocket(`ws://127.0.0.1:${relay.httpServer.address().port}`);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  ws.send(JSON.stringify({ type: 'auth', token: 'wrong-token' }));
  const [code] = await new Promise((resolve) => ws.once('close', (...args) => resolve(args)));
  assert.equal(code, 1008);
});

test('relay stays up and reports health before configuration', async (t) => {
  const relay = createServer(null);

  await new Promise((resolve) => relay.httpServer.listen(0, '127.0.0.1', resolve));
  t.after(() => relay.httpServer.close());
  t.after(() => relay.wss.close());

  const response = await fetch(`http://127.0.0.1:${relay.httpServer.address().port}/health`);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'not_configured');

  const ws = new WebSocket(`ws://127.0.0.1:${relay.httpServer.address().port}`);
  const [code] = await new Promise((resolve) => {
    ws.once('open', () => {
      ws.once('close', (...args) => resolve(args));
    });
  });
  assert.equal(code, 1011);
});
