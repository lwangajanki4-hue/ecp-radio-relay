# ecp-radio-relay

A small Node.js relay that accepts binary audio frames over WebSocket and forwards them to an Icecast mount.

## Run locally

Requires Node.js 18 or newer.

```sh
npm install
PORT=8080 \
ICECAST_HOST=radio.example.com \
ICECAST_PORT=8000 \
ICECAST_MOUNT=/live \
ICECAST_PASSWORD=secret \
npm start
```

Connect a WebSocket client to `ws://localhost:8080`. Messages must contain binary audio data. HTTP `GET /health` returns `200 ok`.

## Configuration

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `8080` | WebSocket and HTTP server port |
| `ICECAST_HOST` | Yes | - | Icecast server hostname |
| `ICECAST_PORT` | No | `80` | Icecast server port |
| `ICECAST_MOUNT` | Yes | - | Source mount, including the leading slash |
| `ICECAST_PASSWORD` | Yes | - | Icecast source password |
| `ICECAST_NAME` | No | `ECP Radio Live` | Stream name sent to Icecast |

## Test

```sh
npm test
```
