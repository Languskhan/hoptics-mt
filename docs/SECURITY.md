# Hoptics MT security notes

Each item gives the problem, the evidence, and what Hoptics MT does about it. Line numbers refer to
meshtastic/firmware at `e42ae674` (2.8.3) unless noted.

## 1. The node's web server has no login and accepts commands from any website (fixed in part)

**Evidence**
- `src/mesh/http/ContentHandler.cpp` registers `/api/v1/toradio` (full radio control, including
  admin/config messages from the local client), `/restart`, `/upload` and `/json/fs/delete/static` on
  **both** the HTTPS and the plain-HTTP server (lines 92-117). There is no authentication check
  anywhere in the file.
- Every API response sets `Access-Control-Allow-Origin: *` (lines 142, 192, 352, 386, 651 and more),
  so a page on *any* website open in a browser on your network can send requests to the node.
- Meshtastic's HTTP API spec lists only "HTTP and HTTPS ... self signed certificates" under Security:
  https://meshtastic.org/docs/development/device/http-api/

**What Hoptics MT does** (`patches/firmware.patch`, only when built with `HOPTICS_UI`)
- CORS is limited to `https://client.meshtastic.org`. The official hosted client keeps working, and
  the client served from the node itself is same-origin so it doesn't need CORS. Other websites can no
  longer drive the radio from your browser.
- `/restart`, `/upload` (replaces web files on the node) and `/json/fs/delete/static` are registered on
  HTTPS only.
- New `/hoptics` page: `Content-Security-Policy` allows no scripts from anywhere and no network calls
  except back to the node. Also `X-Frame-Options: DENY`, `nosniff`, `no-referrer` and `no-store`.
- New `/json/hoptics`: read-only, GET only, no CORS header (other sites can't read it from your browser).

**Since then**: Hoptics builds don't start the stock web server at all, so `/api/v1/toradio`, `/restart`,
`/upload` and the rest above aren't there. The colour boards and Hoptics MT Lite (Station G2) run only the
Hoptics dashboard, behind its PIN (`initHopticsWebServer` in `src/mesh/wifi/WiFiAPClient.cpp`).

**Not fixed (upstream design)**: on Hoptics MT Lite (Station G2) only, the TCP API (port 4403) is open to
anyone *on your Wi-Fi* without a password. That's how the official apps connect over Wi-Fi. The colour boards
don't start it. Keep Wi-Fi-enabled nodes on a trusted network (or a separate IoT VLAN).

## 1a. A client that stops sending could freeze the radio (fixed)

**Evidence**
- The web server runs on the main loop, which also serves the radio. When a request's body is shorter than
  its `Content-Length`, the web server library (`esp32_https_server`, `HTTPRequest::discardRequestBody`)
  waited for the rest in a loop with no pause and no time limit. A client that promised 100 bytes, sent 40
  and stopped froze the radio until the 90 s watchdog restarted it. No PIN was needed: the library does this
  after every request, so any URL worked.
- `hxBody` reset its 5 s timeout on every byte, so a client sending one byte every few seconds held the
  loop for minutes.
- File uploads never fed the watchdog, so an upload longer than 90 s restarted the radio part-way through.

**What Hoptics MT does**
- `patches/https-server.patch`: the library gives up when the client is quiet for 1 s or the body takes
  more than 5 s, and drops the connection instead of reusing it.
- `hxBody` needs a valid `Content-Length` no bigger than the endpoint allows, and has one 3 s deadline
  for the whole body.
- File uploads feed the watchdog, stop after 10 minutes, and write to `name.part` first, so a failed upload
  never destroys the file that was there.

## 1b. Every request paid a new TLS handshake (fixed)

**Evidence**
- The web server library keeps a connection open only when the whole reply fits in its 1400-byte cache
  (`HTTPResponse::writeBytesInternal`); anything bigger was sent with `Connection: close`. The dashboard's
  `/json/hoptics` poll is bigger, so every poll closed the connection and the next request (even a tiny one)
  started a new TLS handshake: 1-2 s each on a Heltec V4-R8.

**What Hoptics MT does**
- `patches/https-server.patch`: a reply whose handler sets `Content-Length` is streamed and counted, and the
  connection stays open only when exactly that many bytes went out. More than declared is never sent (it would be
  read as the next reply); a short reply or a failed write closes the connection as before.
- The dashboard's bigger replies set `Content-Length` (`hxSendBody`).
- The radio still has only 2 HTTPS slots. When both hold kept-open connections, or there's too little memory for
  another TLS session, and a new client knocks, one that has waited 1 s or more for its next request (counted from
  the end of its handshake) is closed to make room, so one browser can't lock others out. Idle connections still
  close after 20 s (now also when the radio's clock wraps after 49.7 days). Plain HTTP (only used while HTTPS isn't
  up) closes big replies as before. No new memory is allocated for any of this.

## 2. Hostile names and messages can't inject code into the web page

Node names and chat come from strangers over the air. The node escapes `"`, `\`, control characters and
`<` in `/json/hoptics` (`HopticsUI::buildSnapshotJson`), and the page renders only with `textContent`
and canvas, never `innerHTML`.
**Tested:** a node named `</script><script>alert(2)</script>` and a message
`<img src=x onerror=alert(1)>` were rendered by headless Chrome as plain text, with zero `<img>` or
`<script>` elements created.

## 3. Private messages stay private

- `/json/hoptics` and the bridge **never include direct messages**. The snapshot builder skips every
  conversation whose key isn't a channel.
- Channel chat is only included after you turn on Settings → Web page → "Show channel chat on web"
  (off by default).
- DMs are sent with Meshtastic's public-key encryption when the other node's key is known, the same as
  the stock UI. Meshtastic DMs have used X25519 public-key crypto since 2.5
  (https://meshtastic.org/blog/introducing-new-public-key-cryptography-in-v2_5/). The DM-spoofing
  downgrade (CVE-2025-53627) is fixed in 2.7.15+
  (https://nvd.nist.gov/vuln/detail/CVE-2025-53627), and this build is 2.8.3.
- **Do a full-erase flash once.** Some vendors' factory flashing gave many devices identical key pairs,
  so their DMs could be decrypted (CVE-2025-52464,
  https://www.sentinelone.com/vulnerability-database/cve-2025-52464/). A full erase makes the node
  generate its own keys.

## 4. Bluetooth pairing

Turning Bluetooth on from Hoptics sets `FIXED_PIN` with a new random 6-digit PIN from the ESP32
hardware RNG (`esp_random()`), shown in Settings. The stock MUI does the same thing (`random(100000,
999999)`, device-ui `TFTView_320x240.cpp` lines 1089-1093). Meshtastic turns Bluetooth off whenever
Wi-Fi is on (https://meshtastic.org/docs/configuration/radio/bluetooth/).

## 5. MQTT

Hoptics only *shows* MQTT (the Live filter, violet pings, the status-bar pill). It doesn't change MQTT
behaviour. Meshtastic's own guidance applies: turn on **Encryption Enabled** (otherwise packets reach
the broker unencrypted even on encrypted channels), and prefer TLS and a private broker. The public
broker is readable by anyone subscribed:
https://meshtastic.org/docs/configuration/module/mqtt/ and
https://meshtastic.org/docs/software/apple/user/mqtt/

## 6. Discord bridge

- The webhook URL is a secret, so it's read from an environment variable on the bridge computer and
  never stored on the radio.
- The bridge refuses URLs that aren't `https://discord.com/api/webhooks/...` (or the discordapp/canary/ptb
  hosts).
- Every post sets `allowed_mentions: {"parse": []}`, so mesh text containing `@everyone`, `@here` or
  role/user mentions can't ping your server. Discord's docs recommend `allowed_mentions` for
  user-generated content: https://docs.discord.com/developers/resources/webhook
- Discord markdown in mesh text is escaped, posts are truncated, and HTTP 429 rate limits are honoured.
  **Tested** against a fake endpoint: `@everyone` arrived with mentions disabled and `**bold**` escaped.

## 7. DNS rebinding and the Files code

- A website can point its own domain name at your radio's local address after your browser has loaded it
  (DNS rebinding), and then read anything the radio serves without a login. Every Hoptics handler (`/hoptics`,
  `/json/hoptics`, `/`, Files over Wi-Fi) now checks the `Host` header and answers only to an IP address, a
  one-word name, or a name under `.local`, `.lan`, `.home`, `.home.arpa`, `.internal` or `.localdomain`, which no
  one can register on the internet. Anything else gets `421 Misdirected Request`.
- The Files code in `X-Hoptics-Code` must be exactly the six digits on the screen (`"123456x"` used to pass as
  123456), and it's compared in constant time.
- The dashboard is plain HTTP, so anyone on the same Wi-Fi can read it, and the Files code while it's in use.
  Turn Files over Wi-Fi on only on a network you trust; it turns itself off after 15 minutes unused.
