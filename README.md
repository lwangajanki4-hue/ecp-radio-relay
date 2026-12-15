# ecp-radio-relay
ecp-radio-relay
package.json
{
  "name": "websocket-icecast-relay",
  "version": "1.0.0",
  "main": "server.js",
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {
    "ws": "^8.16.0"
  }
}
server.js
const WebSocket = require('ws');
const net = require('net');

const PORT = process.env.PORT || 8080;
const ICECAST_HOST = process.env.ICECAST_HOST;
const ICECAST_PORT = process.env.ICECAST_PORT || 80;
const ICECAST_MOUNT = process.env.ICECAST_MOUNT;
const ICECAST_PASSWORD = process.env.ICECAST_PASSWORD;

const wss = new WebSocket.Server({ port: PORT });

wss.on('connection', (ws) => {
  const tcpClient = new net.Socket();
  const auth = Buffer.from(`source:${ICECAST_PASSWORD}`).toString('base64');

  tcpClient.connect(ICECAST_PORT, ICECAST_HOST, () => {
    const headers = [
      `PUT ${ICECAST_MOUNT} HTTP/1.1`,
      `Host: ${ICECAST_HOST}`,
      `Authorization: Basic ${auth}`,
      `Content-Type: audio/mpeg`,
      `Ice-Public: 1`,
      `Ice-Name: ECP Radio Live`,
      `Transfer-Encoding: chunked`,
      '\r\n'
    ].join('\r\n');
    tcpClient.write(headers);
  });

  ws.on('message', (data) => {
    if (tcpClient.writable) {
      const chunk = Buffer.from(data);
      const sizeHex = chunk.length.toString(16);
      tcpClient.write(`${sizeHex}\r\n`);
      tcpClient.write(chunk);
      tcpClient.write('\r\n');
    }
  });

  ws.on('close', () => tcpClient.destroy());
  tcpClient.on('error', () => ws.close());
});
