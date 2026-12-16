/**
 * Samurai Showdown: Motion Katana Duel
 * Dual HTTP (3000) & HTTPS (8443) Server with WebSocket relay
 */

const express = require('express');
const http = require('http');
const https = require('https');
const path = require('path');
const os = require('os');
const WebSocket = require('ws');
const QRCode = require('qrcode');
let selfsigned = null;
try {
  selfsigned = require('selfsigned');
} catch (e) {
  console.warn('selfsigned package not available, HTTPS will be skipped');
}

function getAllLocalIps() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push({ name, address: iface.address });
      }
    }
  }
  return ips;
}

const localIps = getAllLocalIps();
const primaryIp = localIps.length > 0 ? localIps[0].address : 'localhost';
const HTTP_PORT = process.env.PORT || 3000;
const HTTPS_PORT = process.env.HTTPS_PORT || 8443;

const app = express();
app.use(express.json());
// three.module.js needs its sibling three.core.js. Serve both from the installed
// 'three' package (npm install) so they always match.
const threeBuildDir = path.join(__dirname, 'node_modules', 'three', 'build');
if (require('fs').existsSync(path.join(threeBuildDir, 'three.core.js'))) {
  app.use('/js/lib', express.static(threeBuildDir, { etag: false, lastModified: false }));
} else {
  console.warn('WARNING: node_modules/three not found - run "npm install" or the 3D game will not load.');
}
app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  lastModified: false,
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') // always serve the latest game files
}));

// Server info endpoint
app.get('/api/server-info', (req, res) => {
  res.json({
    primaryIp,
    allIps: localIps,
    httpPort: HTTP_PORT,
    httpsPort: HTTPS_PORT,
    httpUrl: `http://${primaryIp}:${HTTP_PORT}`,
    httpsUrl: `https://${primaryIp}:${HTTPS_PORT}`,
    roomCode: 'KATANA-1'
  });
});

// Dynamic QR code generation endpoint
app.get('/api/qr', async (req, res) => {
  const text = req.query.text;
  if (!text) return res.status(400).send('text query required');
  try {
    if (req.query.format === 'json') {
      const dataUrl = await QRCode.toDataURL(text, {
        width: 280,
        margin: 1,
        color: { dark: '#111111', light: '#ffffff' }
      });
      return res.json({ dataUrl });
    }
    const buffer = await QRCode.toBuffer(text, {
      width: 280,
      margin: 1,
      color: { dark: '#111111', light: '#ffffff' }
    });
    res.type('png').send(buffer);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Rooms state
const rooms = {
  'KATANA-1': {
    code: 'KATANA-1',
    arena: 'sakura', // 'sakura', 'volcano', 'cyber', 'bamboo'
    gameState: 'lobby', // 'lobby' | 'playing' | 'paused' (mirrored from the PC host)
    mode: 'versus',     // 'versus' (2 phones) | 'bot' (practice: Player 1 only)
    hostWs: null,
    players: {
      1: {
        ws: null,
        connected: false,
        profile: {
          name: 'Crimson Ronin',
          clan: 'crimson',
          armor: 'oni',
          blade: 'blood',
          stance: 'chudan'
        },
        stats: { hp: 100, maxHp: 100, ki: 0, wins: 0 }
      },
      2: {
        ws: null,
        connected: false,
        profile: {
          name: 'Azure Bushi',
          clan: 'azure',
          armor: 'kabuto',
          blade: 'thunder',
          stance: 'jodan'
        },
        stats: { hp: 100, maxHp: 100, ki: 0, wins: 0 }
      }
    }
  }
};

// Quick health check: http://localhost:3000/api/diag  -> who is connected and what input arrived
app.get('/api/diag', (req, res) => {
  const room = rooms['KATANA-1'];
  const ago = (t) => (t ? ((Date.now() - t) / 1000).toFixed(1) + 's ago' : 'never');
  const st = room.stats || { 1: {}, 2: {} };
  res.json({
    host_screen_connected: !!room.hostWs,
    mode: room.mode,
    game_state: room.gameState,
    player1: { phone_connected: room.players[1].connected, ...st[1], lastAt: undefined, last_input_at: ago(st[1].lastAt) },
    player2: { phone_connected: room.players[2].connected, ...st[2], lastAt: undefined, last_input_at: ago(st[2].lastAt) }
  });
});

// Start servers function
async function startServers() {
  const httpServer = http.createServer(app);
  let httpsServer = null;

  const fs = require('fs');
  const certPath = path.join(__dirname, 'cert.pem');
  const keyPath = path.join(__dirname, 'key.pem');

  if (selfsigned) {
    try {
      let pems;
      if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
        console.log('Loading existing SSL certificate from cache...');
        pems = {
          cert: fs.readFileSync(certPath, 'utf8'),
          private: fs.readFileSync(keyPath, 'utf8')
        };
      } else {
        console.log('Generating local SSL certificate for Wi-Fi mobile sensor support...');
        const sanAttrs = [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' }
        ];
        localIps.forEach(item => {
          sanAttrs.push({ type: 7, ip: item.address });
        });

        pems = await selfsigned.generate([
          { name: 'commonName', value: primaryIp },
          { name: 'organizationName', value: 'Samurai Katana Motion Game' }
        ], {
          days: 365,
          keySize: 2048,
          extensions: [{
            name: 'subjectAltName',
            altNames: sanAttrs
          }]
        });

        fs.writeFileSync(certPath, pems.cert);
        fs.writeFileSync(keyPath, pems.private);
      }

      httpsServer = https.createServer({
        key: pems.private,
        cert: pems.cert
      }, app);
    } catch (err) {
      console.warn('Failed to start HTTPS server:', err.message);
    }
  }

  // WebSocket Servers
  const wssHttp = new WebSocket.Server({ noServer: true });
  let wssHttps = null;
  if (httpsServer) {
    wssHttps = new WebSocket.Server({ noServer: true });
  }

  function handleUpgrade(request, socket, head, wss) {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }

  httpServer.on('upgrade', (req, socket, head) => {
    handleUpgrade(req, socket, head, wssHttp);
  });

  if (httpsServer) {
    httpsServer.on('upgrade', (req, socket, head) => {
      handleUpgrade(req, socket, head, wssHttps);
    });
  }

  // Practice mode: only ONE human plays, always as Player 1. If the lone phone joined as
  // Player 2 (and no Player 1 phone is connected) its input is mapped to Player 1.
  function botSlot(room, playerSlot) {
    if (room.mode !== 'bot') return playerSlot;
    if (playerSlot === 1) return 1;
    return room.players[1].connected ? null : 1;
  }

  // Tell every phone the current mode and whether ITS screen is locked out (practice mode only)
  function broadcastMode(room) {
    [1, 2].forEach(sl => {
      const w = room.players[sl].ws;
      if (w && w.readyState === WebSocket.OPEN) {
        w.send(JSON.stringify({
          type: 'GAME_MODE',
          mode: room.mode,
          lock: room.mode === 'bot' && sl === 2 && room.players[1].connected
        }));
      }
    });
  }

  // Input counters (visible at /api/diag) so you can see whether phone actions reach the server
  function countInput(room, slot, kind) {
    const st = room.stats || (room.stats = { 1: {}, 2: {} });
    st[slot][kind] = (st[slot][kind] || 0) + 1;
    st[slot].last = kind;
    st[slot].lastAt = Date.now();
  }

  function setupWebSocket(wss) {
    // Heartbeat: drop phones that vanished (app closed / Wi-Fi lost) within ~8 seconds
    const heartbeat = setInterval(() => {
      wss.clients.forEach((client) => {
        if (client.isAlive === false) return client.terminate();
        client.isAlive = false;
        try { client.ping(); } catch (e) {}
      });
    }, 4000);
    wss.on('close', () => clearInterval(heartbeat));

    wss.on('connection', (ws) => {
      ws.isAlive = true;
      ws.on('pong', () => { ws.isAlive = true; });
      ws.on('message', () => { ws.isAlive = true; });
      let clientRole = null; // 'host' or 'player'
      let playerSlot = null; // 1 or 2
      const room = rooms['KATANA-1'];

      ws.on('message', (messageRaw) => {
        let data;
        try {
          data = JSON.parse(messageRaw);
        } catch (e) {
          return;
        }

        const { type } = data;

        // PC Host screen registration
        if (type === 'HOST_REGISTER') {
          clientRole = 'host';
          room.hostWs = ws;
          console.log('[Host] PC Screen connected to room KATANA-1');
          ws.send(JSON.stringify({
            type: 'HOST_REGISTERED',
            roomCode: 'KATANA-1',
            arena: room.arena,
            mode: room.mode,
            players: {
              1: { connected: room.players[1].connected, profile: room.players[1].profile },
              2: { connected: room.players[2].connected, profile: room.players[2].profile }
            }
          }));
          return;
        }

        // Phone Controller joins room
        if (type === 'CONTROLLER_JOIN') {
          clientRole = 'player';
          let requestedSlot = data.slot ? parseInt(data.slot) : null;
          if (!requestedSlot || (requestedSlot !== 1 && requestedSlot !== 2)) {
            // Auto-assign available slot
            if (!room.players[1].connected) requestedSlot = 1;
            else if (!room.players[2].connected) requestedSlot = 2;
            else requestedSlot = 1;
          }

          playerSlot = requestedSlot;
          const oldWs = room.players[playerSlot].ws;
          if (oldWs && oldWs !== ws) { try { oldWs.terminate(); } catch (e) {} }
          room.players[playerSlot].ws = ws;
          room.players[playerSlot].connected = true;

          console.log(`[Controller] Phone connected as Player ${playerSlot}`);

          ws.send(JSON.stringify({
            type: 'JOINED_SUCCESS',
            slot: playerSlot,
            profile: room.players[playerSlot].profile,
            roomCode: 'KATANA-1'
          }));
          ws.send(JSON.stringify({ type: 'GAME_STATE', state: room.gameState }));
          broadcastMode(room);

          if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
            room.hostWs.send(JSON.stringify({
              type: 'PLAYER_CONNECTED',
              slot: playerSlot,
              profile: room.players[playerSlot].profile
            }));
          }
          return;
        }

        // Warrior Profile creation / update from phone
        if (type === 'PROFILE_UPDATE' && playerSlot) {
          room.players[playerSlot].profile = {
            ...room.players[playerSlot].profile,
            ...data.profile
          };
          console.log(`[Warrior Created] Player ${playerSlot}: "${room.players[playerSlot].profile.name}" (Clan: ${room.players[playerSlot].profile.clan})`);

          if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
            room.hostWs.send(JSON.stringify({
              type: 'PLAYER_PROFILE_UPDATED',
              slot: playerSlot,
              profile: room.players[playerSlot].profile
            }));
          }
          return;
        }

        // Katana Orientation & Angle Stream (gyroscope)
        if (type === 'KATANA_MOTION' && playerSlot) {
          const slotOut = botSlot(room, playerSlot);
          if (!slotOut) return; // practice mode: only Player 1 plays
          if ('KATANA_MOTION' !== 'KATANA_MOTION') countInput(room, playerSlot, 'KATANA_MOTION' === 'ACTION' ? 'ACTION:' + (data.action || '') : 'KATANA_MOTION');
          if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
            room.hostWs.send(JSON.stringify({
              type: 'KATANA_MOTION',
              slot: slotOut,
              motion: data.motion
            }));
          }
          return;
        }

        // Katana Swing detection (intensity, slash direction, velocity spike)
        if (type === 'KATANA_SWING' && playerSlot) {
          const slotOut = botSlot(room, playerSlot);
          if (!slotOut) return; // practice mode: only Player 1 plays
          if ('KATANA_SWING' !== 'KATANA_MOTION') countInput(room, playerSlot, 'KATANA_SWING' === 'ACTION' ? 'ACTION:' + (data.action || '') : 'KATANA_SWING');
          if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
            room.hostWs.send(JSON.stringify({
              type: 'KATANA_SWING',
              slot: slotOut,
              swing: data.swing
            }));
          }
          return;
        }

        // Tactical Movement / Footwork / Guard / Kick actions
        if (type === 'ACTION' && playerSlot) {
          const slotOut = botSlot(room, playerSlot);
          if (!slotOut) return; // practice mode: only Player 1 plays
          if ('ACTION' !== 'KATANA_MOTION') countInput(room, playerSlot, 'ACTION' === 'ACTION' ? 'ACTION:' + (data.action || '') : 'ACTION');
          if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
            room.hostWs.send(JSON.stringify({
              type: 'PLAYER_ACTION',
              slot: slotOut,
              action: data.action,
              value: data.value
            }));
          }
          return;
        }

        // Arena selection change
        if (type === 'SELECT_ARENA' && data.arena) {
          room.arena = data.arena;
          console.log(`[Arena Selected] Changed to: ${room.arena}`);
          const arenaMsg = JSON.stringify({ type: 'ARENA_CHANGED', arena: room.arena });
          if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
            room.hostWs.send(arenaMsg);
          }
          [1, 2].forEach(s => {
            if (room.players[s].ws && room.players[s].ws.readyState === WebSocket.OPEN) {
              room.players[s].ws.send(arenaMsg);
            }
          });
          return;
        }

        // Host sends Combat Feedback back to Phone Controller (Haptic + HP/Ki sync)
        if (type === 'COMBAT_FEEDBACK' && clientRole === 'host') {
          const targetSlot = data.targetSlot;
          if (targetSlot && room.players[targetSlot] && room.players[targetSlot].ws) {
            if (room.players[targetSlot].ws.readyState === WebSocket.OPEN) {
              room.players[targetSlot].ws.send(JSON.stringify({
                type: 'HAPTIC_EVENT',
                eventType: data.eventType, // 'hit', 'clash', 'parry', 'damage', 'ko', 'swing', 'special_ready'
                hp: data.hp,
                ki: data.ki,
                message: data.message
              }));
            }
          } else if (!targetSlot) {
            [1, 2].forEach(s => {
              if (room.players[s].ws && room.players[s].ws.readyState === WebSocket.OPEN) {
                room.players[s].ws.send(JSON.stringify({
                  type: 'HAPTIC_EVENT',
                  eventType: data.eventType,
                  hp: data.hp,
                  ki: data.ki,
                  message: data.message
                }));
              }
            });
          }
          return;
        }

        // Phone asks the PC to pause / resume the duel
        if (type === 'GAME_CONTROL' && playerSlot) {
          if (['pause', 'resume'].includes(data.command) && room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
            room.hostWs.send(JSON.stringify({ type: 'GAME_CONTROL', slot: playerSlot, command: data.command }));
          }
          return;
        }

        // Host (PC) switches between 2-player and practice-vs-bot
        if (type === 'GAME_MODE' && clientRole === 'host') {
          if (['versus', 'bot'].includes(data.mode)) {
            room.mode = data.mode;
            broadcastMode(room);
          }
          return;
        }

        // Host (PC) announces lobby / playing / paused so phones can mirror it
        if (type === 'GAME_STATE' && clientRole === 'host') {
          if (['lobby', 'playing', 'paused'].includes(data.state)) {
            room.gameState = data.state;
            const stateMsg = JSON.stringify({ type: 'GAME_STATE', state: room.gameState });
            [1, 2].forEach(s => {
              if (room.players[s].ws && room.players[s].ws.readyState === WebSocket.OPEN) {
                room.players[s].ws.send(stateMsg);
              }
            });
          }
          return;
        }

        // Ping for network latency measurement
        if (type === 'PING') {
          ws.send(JSON.stringify({ type: 'PONG', timestamp: data.timestamp }));
        }
      });

      ws.on('close', () => {
        if (clientRole === 'host') {
          if (room.hostWs !== ws) return; // stale socket, a newer host already took over
          console.log('[Host] PC Screen disconnected');
          room.hostWs = null;
          room.gameState = 'lobby';
          room.mode = 'versus';
        } else if (playerSlot) {
          if (room.players[playerSlot].ws !== ws) return; // replaced by a newer connection
          console.log(`[Controller] Player ${playerSlot} disconnected`);
          room.players[playerSlot].connected = false;
          room.players[playerSlot].ws = null;
          broadcastMode(room);
          if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
            room.hostWs.send(JSON.stringify({
              type: 'PLAYER_DISCONNECTED',
              slot: playerSlot
            }));
          }
        }
      });
    });
  }

  setupWebSocket(wssHttp);
  if (wssHttps) {
    setupWebSocket(wssHttps);
  }

  httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`\n=============================================================`);
    console.log(`⚔️  SAMURAI SHOWDOWN: 2-PLAYER MOTION KATANA DUEL  ⚔️`);
    console.log(`=============================================================`);
    console.log(`🖥️  PC Host Screen (Open in browser on this PC):`);
    console.log(`    http://localhost:${HTTP_PORT}`);
    console.log(`    http://${primaryIp}:${HTTP_PORT}`);
    console.log(`\n📱  Phone Controllers (Connect phones to same Wi-Fi):`);
    console.log(`    📱 HTTP:  http://${primaryIp}:${HTTP_PORT}/controller.html`);
    if (httpsServer) {
      console.log(`    🔒 HTTPS: https://${primaryIp}:${HTTPS_PORT}/controller.html`);
      console.log(`       (HTTPS recommended for mobile gyroscope & vibration)`);
    }
    console.log(`=============================================================\n`);
  });

  if (httpsServer) {
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      console.log(`[HTTPS Server] Active on port ${HTTPS_PORT}`);
    });
  }
}

startServers().catch(err => {
  console.error('Server startup error:', err);
});
