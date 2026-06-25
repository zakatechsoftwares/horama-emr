import { WebSocketServer, WebSocket } from "ws";
import { UserRole, NotificationType } from "@emr/shared";

interface AuthenticatedSocket extends WebSocket {
  userId?: string;
  role?: UserRole;
  isAlive?: boolean;
}

class WsManager {
  private wss: WebSocketServer | null = null;
  private clients: Set<AuthenticatedSocket> = new Set();

  init(wss: WebSocketServer) {
    this.wss = wss;

    wss.on("connection", (ws: AuthenticatedSocket, req) => {
      ws.isAlive = true;

      ws.on("pong", () => {
        ws.isAlive = true;
      });

      ws.on("message", (data: Buffer) => {
        try {
          const msg = JSON.parse(data.toString());

          // Client authenticates itself after connection
          if (msg.type === "AUTH") {
            ws.userId = msg.userId;
            ws.role = msg.role as UserRole;
            this.clients.add(ws);
            ws.send(JSON.stringify({ type: "AUTH_OK" }));
          }
        } catch {
          // ignore malformed messages
        }
      });

      ws.on("close", () => {
        this.clients.delete(ws);
      });

      ws.on("error", () => {
        this.clients.delete(ws);
      });
    });

    // Heartbeat — remove dead connections every 30s
    const interval = setInterval(() => {
      this.clients.forEach((ws) => {
        if (!ws.isAlive) {
          this.clients.delete(ws);
          ws.terminate();
          return;
        }
        ws.isAlive = false;
        ws.ping();
      });
    }, 30_000);

    wss.on("close", () => clearInterval(interval));

    console.log("🔌 WebSocket manager initialized");
  }

  /** Broadcast to all connected clients matching role filter */
  broadcast(
    type: NotificationType,
    payload: Record<string, unknown>,
    targetRoles?: UserRole[]
  ) {
    const event = JSON.stringify({
      type,
      payload,
      timestamp: new Date().toISOString(),
    });

    this.clients.forEach((ws) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (targetRoles && ws.role && !targetRoles.includes(ws.role)) return;
      ws.send(event);
    });
  }

  /** Send to a specific user by userId */
  sendToUser(userId: string, type: NotificationType, payload: Record<string, unknown>) {
    const event = JSON.stringify({ type, payload, timestamp: new Date().toISOString() });
    this.clients.forEach((ws) => {
      if (ws.readyState === WebSocket.OPEN && ws.userId === userId) {
        ws.send(event);
      }
    });
  }

  get connectedCount() {
    return this.clients.size;
  }
}

export const wsManager = new WsManager();
