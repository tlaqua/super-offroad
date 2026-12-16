import { DurableObject } from "cloudflare:workers";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // WebSocket upgrade route into a named RaceRoom Durable Object
    if (url.pathname === "/api/ws") {
      const roomCode = (url.searchParams.get("room") || "ARENA-1")
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 16) || "ARENA-1";

      const id = env.RACE_ROOM.idFromName(roomCode);
      const stub = env.RACE_ROOM.get(id);
      return stub.fetch(request);
    }

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true, game: "Super Off Road 3D" });
    }

    // Serve static files from ./public
    return env.ASSETS.fetch(request);
  },
};

export class RaceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.roomMeta = {
      phase: "lobby", // lobby | racing | shop
      trackIndex: 0,
      raceSeed: 1,
    };
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const url = new URL(request.url);
    const room = (url.searchParams.get("room") || "ARENA-1").toUpperCase();
    const rawName = (url.searchParams.get("name") || "DRIVER").trim().slice(0, 14);
    const name = rawName || "DRIVER";

    const sockets = this.ctx.getWebSockets();
    const usedSlots = new Set();
    for (const ws of sockets) {
      const att = ws.deserializeAttachment();
      if (att && att.slot >= 0 && att.slot < 4) usedSlots.add(att.slot);
    }

    // Assign lowest open truck slot 0..3, or -1 (spectator) if full
    let slot = -1;
    for (let i = 0; i < 4; i++) {
      if (!usedSlots.has(i)) {
        slot = i;
        break;
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // WebSocket Hibernation API keeps Free Plan compute usage minimal
    this.ctx.acceptWebSocket(server);
    const playerId = crypto.randomUUID().slice(0, 8);

    server.serializeAttachment({
      id: playerId,
      name,
      slot,
      room,
      ready: false,
    });

    // Send initial welcome packet to joining client
    server.send(
      JSON.stringify({
        type: "welcome",
        id: playerId,
        slot,
        room,
        meta: this.roomMeta,
      })
    );

    this.broadcastRoster();

    return new Response(null, { status: 101, webSocket: client });
  }

  getHostSlot(sockets) {
    let host = 99;
    for (const ws of sockets) {
      const att = ws.deserializeAttachment();
      if (att && att.slot >= 0 && att.slot < host) host = att.slot;
    }
    return host === 99 ? -1 : host;
  }

  broadcastRoster() {
    const sockets = this.ctx.getWebSockets();
    const hostSlot = this.getHostSlot(sockets);
    const players = [];

    for (const ws of sockets) {
      const att = ws.deserializeAttachment();
      if (att && att.slot >= 0) {
        players.push({
          id: att.id,
          slot: att.slot,
          name: att.name,
          ready: !!att.ready,
        });
      }
    }
    players.sort((a, b) => a.slot - b.slot);

    const payload = JSON.stringify({
      type: "roster",
      hostSlot,
      players,
      humanCount: players.length,
      meta: this.roomMeta,
    });

    for (const ws of sockets) {
      try {
        ws.send(payload);
      } catch {
        // Ignore broken sockets; webSocketClose cleans them up
      }
    }
  }

  relay(sender, rawMessage) {
    const sockets = this.ctx.getWebSockets();
    for (const ws of sockets) {
      if (ws === sender) continue;
      try {
        ws.send(rawMessage);
      } catch {
        // Ignore closed socket
      }
    }
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== "string") return;
    let data;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }

    const att = ws.deserializeAttachment();
    if (!att) return;

    const sockets = this.ctx.getWebSockets();
    const hostSlot = this.getHostSlot(sockets);

    switch (data.type) {
      case "ping":
        ws.send(JSON.stringify({ type: "pong", t: data.t }));
        return;

      case "ready":
        att.ready = !!data.ready;
        ws.serializeAttachment(att);
        this.broadcastRoster();
        return;

      case "start_race":
        if (att.slot === hostSlot) {
          this.roomMeta.phase = "racing";
          this.roomMeta.trackIndex = Number(data.trackIndex) || 0;
          this.roomMeta.raceSeed = Math.floor(Math.random() * 999999);
          for (const s of sockets) {
            const a = s.deserializeAttachment();
            if (a) {
              a.ready = false;
              s.serializeAttachment(a);
            }
          }
          const msg = JSON.stringify({
            type: "race_start",
            trackIndex: this.roomMeta.trackIndex,
            seed: this.roomMeta.raceSeed,
          });
          for (const s of sockets) {
            try { s.send(msg); } catch {}
          }
          this.broadcastRoster();
        }
        return;

      case "race_phase":
        if (att.slot === hostSlot) {
          this.roomMeta.phase = data.phase || "shop";
          this.relay(ws, message);
        }
        return;

      // High-frequency player state, host AI/pickup state, nitro & collision events
      case "u":
      case "h":
      case "ev":
        // Stamp authoritative slot so clients cannot spoof another player
        data.s = att.slot;
        this.relay(ws, JSON.stringify(data));
        return;
    }
  }

  async webSocketClose(ws) {
    try {
      ws.close();
    } catch {}
    const remaining = this.ctx.getWebSockets().filter((s) => s !== ws);
    if (remaining.length === 0) {
      this.roomMeta.phase = "lobby";
      this.roomMeta.trackIndex = 0;
    } else {
      this.broadcastRoster();
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
