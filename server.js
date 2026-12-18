const http = require('http');
const net = require('net');
const WebSocket = require('ws');

const requiredConfig = [
  'ICECAST_HOST',
  'ICECAST_MOUNT',
  'ICECAST_PASSWORD'
];

function readConfig(env = process.env) {
  for (const name of requiredConfig) {
    if (!env[name]) {
      throw new Error(`Missing required environment variable: ${name}`);
    }
  }

  const port = Number(env.PORT || 8080);
  const icecastPort = Number(env.ICECAST_PORT || 80);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }
  if (!Number.isInteger(icecastPort) || icecastPort < 1 || icecastPort > 65535) {
    throw new Error('ICECAST_PORT must be an integer between 1 and 65535');
  }

  return {
    port,
    icecastHost: env.ICECAST_HOST,
    icecastPort,
    icecastMount: env.ICECAST_MOUNT,
    icecastPassword: env.ICECAST_PASSWORD,
    icecastName: env.ICECAST_NAME || 'ECP Radio Live'
  };
}

function createServer(config) {
  const httpServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocket.Server({ noServer: true });

  wss.on('connection', (ws) => {
    const tcpClient = new net.Socket();
    let tcpConnected = false;
    let closed = false;

    const closeRelay = () => {
      if (closed) return;
      closed = true;
      if (tcpClient.writable) {
        tcpClient.end();
      } else {
        tcpClient.destroy();
      }
    };

    tcpClient.once('connect', () => {
      tcpConnected = true;
      const auth = Buffer.from(`source:${config.icecastPassword}`).toString('base64');
      const headers = [
        `SOURCE ${config.icecastMount} HTTP/1.0`,
        `Host: ${config.icecastHost}:${config.icecastPort}`,
        `Authorization: Basic ${auth}`,
        'Content-Type: audio/mpeg',
        'Ice-Public: 1',
        `Ice-Name: ${config.icecastName}`,
        'Connection: close',
        '',
        ''
      ].join('\r\n');
      tcpClient.write(headers);
    });

    tcpClient.on('error', (error) => {
      ws.close(1011, 'Icecast connection failed');
      if (process.env.NODE_ENV !== 'test') {
        console.error(`Icecast connection error: ${error.message}`);
      }
    });

    tcpClient.once('close', () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Icecast connection closed');
      }
    });

    ws.once('close', closeRelay);
    ws.once('error', closeRelay);

    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        ws.close(1003, 'Binary audio frames required');
        return;
      }
      if (tcpConnected && tcpClient.writable) {
        tcpClient.write(Buffer.from(data));
      }
    });

    tcpClient.connect(config.icecastPort, config.icecastHost);
  });

  httpServer.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  return { httpServer, wss };
}

function start() {
  const config = readConfig();
  const { httpServer } = createServer(config);

  httpServer.listen(config.port, () => {
    console.log(`WebSocket relay listening on port ${config.port}`);
  });

  const shutdown = () => {
    httpServer.close(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (require.main === module) {
  try {
    start();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { createServer, readConfig };
