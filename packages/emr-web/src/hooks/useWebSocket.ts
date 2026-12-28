"use client";
import { useEffect, useRef } from "react";
import { staffSession as Cookies } from "@/lib/paymentTest";
import { WS_URL } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { NotificationType } from "@emr/shared";

type WsHandler = (payload: Record<string, unknown>) => void;
type HandlerMap = Partial<Record<NotificationType, WsHandler>>;

// A single WebSocket connection is shared across every component that calls
// useWebSocket — this hook is mounted on ~30 pages/components (TopBar plus most
// dashboard pages), and previously each mount opened its own socket. Combined
// with a reconnect-on-close loop that had no "am I still mounted" guard, every
// page navigation could leave behind an orphaned socket that reconnected forever.
// Now the connection itself is module-level state tied to the logged-in user,
// not to any component's lifecycle; each hook instance only registers its
// handler map into `listeners` and the shared dispatcher fans out to all of them.
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
let connectedUserId: string | null = null;
const listeners = new Set<{ current: HandlerMap }>();

const MAX_RECONNECT_DELAY_MS = 30_000;
const BASE_RECONNECT_DELAY_MS = 3_000;

function teardown() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  reconnectAttempts = 0;
  connectedUserId = null;
  if (socket) {
    const s = socket;
    socket = null;
    s.onopen = null;
    s.onmessage = null;
    s.onclose = null;
    s.onerror = null;
    s.close();
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  // Backs off on repeated failures (e.g. an access token that's expired while the
  // user was idle) instead of hammering the server every 3s indefinitely — resets
  // to the base delay as soon as a connection actually succeeds.
  const delay = Math.min(BASE_RECONNECT_DELAY_MS * 2 ** reconnectAttempts, MAX_RECONNECT_DELAY_MS);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    const current = useAuthStore.getState().user;
    if (current && current.id === connectedUserId) connect(current.id);
  }, delay);
}

function connect(userId: string) {
  connectedUserId = userId;
  const ws = new WebSocket(WS_URL);
  socket = ws;

  ws.onopen = () => {
    // userId/role are never trusted from this message — the server derives both
    // from the verified JWT itself, so a client can't claim another user's
    // identity or role to intercept their notifications.
    const token = Cookies.get("emr_access_token");
    ws.send(JSON.stringify({ type: "AUTH", token }));
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === "AUTH_OK") {
        reconnectAttempts = 0;
        return;
      }
      if (msg.type === "AUTH_ERROR") {
        // Access token was missing/expired — the axios interceptor refreshes it
        // on the next REST call, so back off and retry rather than hot-looping.
        ws.close();
        return;
      }
      const { type, payload } = msg as { type: NotificationType; payload: Record<string, unknown> };
      listeners.forEach((ref) => {
        const handler = ref.current[type];
        if (handler) handler(payload);
      });
    } catch {}
  };

  ws.onclose = () => {
    if (socket !== ws) return; // superseded by a newer connection or an explicit teardown
    socket = null;
    reconnectAttempts += 1;
    scheduleReconnect();
  };
}

export function useWebSocket(handlers: HandlerMap) {
  const { user } = useAuthStore();
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    listeners.add(handlersRef);
    return () => {
      listeners.delete(handlersRef);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user && connectedUserId !== user.id) {
      teardown();
      connect(user.id);
    } else if (!user && connectedUserId) {
      teardown();
    }
  }, [user]);
}
