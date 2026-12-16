import { DurableObject } from "cloudflare:workers";

const STALE_TIMEOUT_MS = 18_000;
const WATCHDOG_INTERVAL_MS = 10_000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/ws") {
      const roomCode =
        (url.searchParams.get("room") || "ARENA-1")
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

  getActiveSockets(excludeWs = null) {
    const result = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        continue;
      }
      if (!att || att.closed) continue;
      result.push({ ws, att });
    }
    return result;
  }

  async ensureWatchdog() {
    if (this.getActiveSockets().length > 0) {
      const existing = await this.ctx.storage.getAlarm();
      if (!existing) {
        await this.ctx.storage.setAlarm(Date.now() + WATCHDOG_INTERVAL_MS);
      }
    }
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const url = new URL(request.url);
    const room = (url.searchParams.get("room") || "ARENA-1").toUpperCase();
    const rawName = (url.searchParams.get("name") || "DRIVER").trim().slice(0, 14);
    const name = rawName || "DRIVER";

    const active = this.getActiveSockets();
    const usedSlots = new Set();
    for (const { att } of active) {
      if (att.slot >= 0 && att.slot < 4) usedSlots.add(att.slot);
    }

    let slot = -1;
    for (let i = 0; i < 4; i++) {
      if (!usedSlots.has(i)) {
        slot = i;
        break;
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    const playerId = crypto.randomUUID().slice(0, 8);

    server.serializeAttachment({
      id: playerId,
      name,
      slot,
      room,
      ready: false,
      closed: false,
      lastSeen: Date.now(),
    });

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
    await this.ensureWatchdog();

    return new Response(null, { status: 101, webSocket: client });
  }

  getHostSlot(activeList) {
    let host = 99;
    for (const { att } of activeList) {
      if (att.slot >= 0 && att.slot < host) host = att.slot;
    }
    return host === 99 ? -1 : host;
  }

  broadcastRoster(excludeWs = null, leftInfo = null) {
    const active = this.getActiveSockets(excludeWs);

    if (active.length === 0) {
      this.roomMeta.phase = "lobby";
      this.roomMeta.trackIndex = 0;
      return;
    }

    const hostSlot = this.getHostSlot(active);
    const players = active
      .filter(({ att }) => att.slot >= 0)
      .map(({ att }) => ({
        id: att.id,
        slot: att.slot,
        name: att.name,
        ready: !!att.ready,
      }))
      .sort((a, b) => a.slot - b.slot);

    const rosterPayload = JSON.stringify({
      type: "roster",
      hostSlot,
      players,
      humanCount: players.length,
      meta: this.roomMeta,
    });

    const leftPayload = leftInfo
      ? JSON.stringify({
          type: "player_left",
          slot: leftInfo.slot,
          name: leftInfo.name,
          newHostSlot: hostSlot,
        })
      : null;

    const deadSockets = [];
    for (const { ws } of active) {
      try {
        if (leftPayload) ws.send(leftPayload);
        ws.send(rosterPayload);
      } catch {
        deadSockets.push(ws);
      }
    }

    // If any send failed, immediately evict those dead sockets too
    for (const dead of deadSockets) {
      this.evictSocket(dead);
    }
  }

  relay(sender, rawMessage) {
    const active = this.getActiveSockets(sender);
    const deadSockets = [];
    for (const { ws } of active) {
      try {
        ws.send(rawMessage);
      } catch {
        deadSockets.push(ws);
      }
    }
    for (const dead of deadSockets) {
      this.evictSocket(dead);
    }
  }

  evictSocket(ws) {
    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {}

    // Prevent double-broadcast if already marked closed
    if (att?.closed) return;

    const leftInfo = att && att.slot >= 0 ? { slot: att.slot, name: att.name } : null;
    if (att) {
      att.closed = true;
      try {
        ws.serializeAttachment(att);
      } catch {}
    }

    try {
      ws.close(1000, "closed");
    } catch {}

    this.broadcastRoster(ws, leftInfo);
  }

  // Watchdog alarm sweeps half-open / crashed / sleeping-iPad sockets
  async alarm() {
    const now = Date.now();
    const active = this.getActiveSockets();

    for (const { ws, att } of active) {
      if (now - (att.lastSeen || 0) > STALE_TIMEOUT_MS) {
        this.evictSocket(ws);
      }
    }

    // Keep watchdog running ONLY while active players remain (zero idle Free Plan usage!)
    if (this.getActiveSockets().length > 0) {
      await this.ctx.storage.setAlarm(Date.now() + WATCHDOG_INTERVAL_MS);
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

    let att;
    try {
      att = ws.deserializeAttachment();
    } catch {
      return;
    }
    if (!att || att.closed) return;

    // Refresh liveness timestamp on every incoming message
    att.lastSeen = Date.now();
    try {
      ws.serializeAttachment(att);
    } catch {}

    // Explicit graceful leave sent when browser/tab closes
    if (data.type === "leave") {
      this.evictSocket(ws);
      return;
    }

    if (data.type === "ping") {
      try {
        ws.send(JSON.stringify({ type: "pong", t: data.t }));
      } catch {
        this.evictSocket(ws);
      }
      return;
    }

    const active = this.getActiveSockets();
    const hostSlot = this.getHostSlot(active);

    switch (data.type) {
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
          for (const { ws: s, att: a } of active) {
            a.ready = false;
            try {
              s.serializeAttachment(a);
            } catch {}
          }
          const msg = JSON.stringify({
            type: "race_start",
            trackIndex: this.roomMeta.trackIndex,
            seed: this.roomMeta.raceSeed,
          });
          for (const { ws: s } of active) {
            try {
              s.send(msg);
            } catch {}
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

      case "u":
      case "h":
      case "ev":
        data.s = att.slot;
        this.relay(ws, JSON.stringify(data));
        return;
    }
  }

  async webSocketClose(ws) {
    this.evictSocket(ws);
  }

  async webSocketError(ws) {
    this.evictSocket(ws);
  }
}
