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
RELAY_TOKEN=choose-a-long-random-token \
npm start
```

Connect a WebSocket client to `ws://localhost:8080`. Before sending audio, send a text message containing `{"type":"auth","token":"your-relay-token"}`. After authentication, send binary audio frames. HTTP `GET /health` returns `200 ok` when relay settings are configured and `200 not_configured`
before deployment secrets are added.

## Configuration

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `8080` | WebSocket and HTTP server port |
| `ICECAST_HOST` | Yes | - | Icecast server hostname |
| `ICECAST_PORT` | No | `80` | Icecast server port |
| `ICECAST_MOUNT` | Yes | - | Source mount, including the leading slash |
| `ICECAST_PASSWORD` | Yes | - | Icecast source password |
| `ICECAST_NAME` | No | `ECP Radio Live` | Stream name sent to Icecast |
| `RELAY_TOKEN` | Yes | - | Shared token required before a client can stream |

## Deploy on Render

[Create the Render service from this repository](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Flwangajanki4-hue%2Fecp-radio-relay). Set the prompted Icecast settings and a long random `RELAY_TOKEN` in Render; do not commit secrets. Render's service URL uses HTTPS; WebSocket clients should connect using the same hostname with the `wss://` scheme.

## Test

```sh
npm test
```
