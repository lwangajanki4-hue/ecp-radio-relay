const http = require('http');
const crypto = require('crypto');
const net = require('net');
const WebSocket = require('ws');

const requiredConfig = [
  'ICECAST_HOST',
  'ICECAST_MOUNT',
  'ICECAST_PASSWORD',
  'RELAY_TOKEN'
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
    icecastName: env.ICECAST_NAME || 'ECP Radio Live',
    relayToken: env.RELAY_TOKEN
  };
}

function tokensMatch(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createServer(config) {
  const httpServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(config && config.configured !== false ? 'ok' : 'not_configured');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocket.Server({ noServer: true, maxPayload: 1024 * 1024 });

  wss.on('connection', (ws) => {
    if (!config || config.configured === false) {
      ws.close(1011, 'Relay is not configured');
      return;
    }

    const tcpClient = new net.Socket();
    let tcpConnected = false;
    let closed = false;
    let authenticated = false;
    let pendingAudio = [];
    let pendingAudioBytes = 0;
    const maxPendingAudioBytes = 1024 * 1024;

    const authTimer = setTimeout(() => {
      if (!authenticated) ws.close(1008, 'Authentication required');
    }, 10000);

    const closeRelay = () => {
      if (closed) return;
      closed = true;
      clearTimeout(authTimer);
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
      for (const chunk of pendingAudio) {
        tcpClient.write(chunk);
      }
      pendingAudio = [];
      pendingAudioBytes = 0;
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
      if (!authenticated) {
        if (isBinary) {
          ws.close(1008, 'Authenticate before sending audio');
          return;
        }

        let message;
        try {
          message = JSON.parse(data.toString());
        } catch {
          ws.close(1008, 'Invalid authentication message');
          return;
        }

        if (!message ||
            typeof message !== 'object' ||
            message.type !== 'auth' ||
            typeof message.token !== 'string' ||
            !tokensMatch(message.token, config.relayToken)) {
          ws.close(1008, 'Authentication failed');
          return;
        }

        authenticated = true;
        clearTimeout(authTimer);
        tcpClient.connect(config.icecastPort, config.icecastHost);
        return;
      }

      if (!isBinary) {
        ws.close(1003, 'Binary audio frames required');
        return;
      }
      const chunk = Buffer.from(data);
      if (tcpConnected && tcpClient.writable) {
        tcpClient.write(chunk);
      } else if (pendingAudioBytes + chunk.length <= maxPendingAudioBytes) {
        pendingAudio.push(chunk);
        pendingAudioBytes += chunk.length;
      } else {
        ws.close(1013, 'Icecast connection is not ready');
      }
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  return { httpServer, wss };
}

function start() {
  let config;
  try {
    config = readConfig();
  } catch (error) {
    console.error(error.message);
    console.error('Relay is starting without configuration; /health will report not_configured');
    config = {
      configured: false,
      port: Number(process.env.PORT || 8080)
    };
  }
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
  start();
}

module.exports = { createServer, readConfig };
