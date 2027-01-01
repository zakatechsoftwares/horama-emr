import { validSession } from "./adminSession";
import { enforced, socketAllowed } from "./subscriptionGate";
import { WebSocketServer, WebSocket } from "ws";
import jwt from "jsonwebtoken";
import { UserRole, NotificationType } from "@emr/shared";
import { runInHospital, cloudMode, currentHospital, hospitalFromAccessToken } from "./tenant";

interface AuthenticatedSocket extends WebSocket {
  userId?: string;
  role?: UserRole;
  hospitalId?: string;
  isAlive?: boolean;
}

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";

/** Cloud: only sockets of the hospital whose request or job is running; none if there is no hospital. */
function sameHospital(ws: AuthenticatedSocket) {
  if (!cloudMode) return true;
  const h = currentHospital();
  return !!h && ws.hospitalId === h;
}

class WsManager {
  disconnectAdmin(id: string) {
    for (const ws of this.clients) if (ws.userId === id && sameHospital(ws)) ws.terminate();
  }
  /** Any role: close this user's live sockets in the current hospital (after a password change). */
  disconnectUser(id: string) { this.disconnectAdmin(id); }
  private wss: WebSocketServer | null = null;
  private clients: Set<AuthenticatedSocket> = new Set();

  init(wss: WebSocketServer) {
    this.wss = wss;

    wss.on("connection", (ws: AuthenticatedSocket, req) => {
      ws.isAlive = true;

      ws.on("pong", () => {
        ws.isAlive = true;
      });

      ws.on("message", async (data: Buffer) => {
        try {
          const msg = JSON.parse(data.toString());

          // Client authenticates itself with the same access token used for REST
          // calls — userId/role are derived from the verified JWT, never trusted
          // from the message body. Previously this accepted a bare {userId, role}
          // from the client, so anyone who could reach the server could claim any
          // identity/role and receive that user's or role's live notifications
          // (patient names, lab results, dispute reasons, etc.).
          if (msg.type === "AUTH") {
            if (typeof msg.token !== "string" || !msg.token) {
              ws.send(JSON.stringify({ type: "AUTH_ERROR", error: "Missing token" }));
              return;
            }
            try {
              const payload = jwt.verify(msg.token, JWT_SECRET) as { sub: string; role: UserRole; revision?: string };
              // Cloud: a socket belongs to the hospital named in its token and only hears that hospital.
              const hid = cloudMode ? hospitalFromAccessToken(msg.token) : undefined;
              if (cloudMode && !hid) throw new Error("No hospital");
              if (hid && enforced) {
                if (!await socketAllowed(hid)) {
                  this.clients.delete(ws);
                  ws.close(4003, "Hospital access restricted");
                  return;
                }
                if (ws.readyState !== WebSocket.OPEN) return;
              }
              if (hid && !await runInHospital(hid, () => validSession(payload.sub, payload.role, payload.revision))) throw Error("Expired session");
              ws.userId = payload.sub;
              ws.role = payload.role;
              ws.hospitalId = hid;
              this.clients.add(ws);
              ws.send(JSON.stringify({ type: "AUTH_OK" }));
            } catch {
              ws.send(JSON.stringify({ type: "AUTH_ERROR", error: "Invalid or expired token" }));
            }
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

    // Heartbeat — remove dead connections every 30s. Only authenticated sockets
    // are tracked in `this.clients`, so a socket that never sends a valid AUTH
    // is never added here; it's left to `ws`'s own handling rather than this loop.
    const interval = setInterval(() => {
      this.clients.forEach((ws) => {
        if (!ws.isAlive) {
          this.clients.delete(ws);
          ws.terminate();
          return;
        }
        if (enforced && ws.hospitalId) {
          void socketAllowed(ws.hospitalId).then(ok => {
            if (!ok) {
              this.clients.delete(ws);
              ws.close(4003, "Hospital access restricted");
            }
          });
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
      if (!sameHospital(ws)) return;
      if (targetRoles && ws.role && !targetRoles.includes(ws.role)) return;
      // A single client's socket throwing mid-send (e.g. it closed between the
      // readyState check above and this call) must not abort delivery to every
      // other client still being iterated in this same forEach.
      try {
        ws.send(event);
      } catch (err) {
        console.error("[wsManager] broadcast: failed to send to a client:", err);
      }
    });
  }

  /** Send to a specific user by userId */
  sendToUser(userId: string, type: NotificationType, payload: Record<string, unknown>) {
    const event = JSON.stringify({ type, payload, timestamp: new Date().toISOString() });
    this.clients.forEach((ws) => {
      if (ws.readyState === WebSocket.OPEN && ws.userId === userId && sameHospital(ws)) {
        try {
          ws.send(event);
        } catch (err) {
          console.error(`[wsManager] sendToUser: failed to send to user ${userId}:`, err);
        }
      }
    });
  }

  get connectedCount() {
    return this.clients.size;
  }
}

export const wsManager = new WsManager();
