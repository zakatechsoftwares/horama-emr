"use client";
import { useEffect, useRef, useCallback } from "react";
import { WS_URL } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { NotificationType } from "@emr/shared";

type WsHandler = (payload: Record<string, unknown>) => void;

export function useWebSocket(handlers: Partial<Record<NotificationType, WsHandler>>) {
  const { user } = useAuthStore();
  const wsRef = useRef<WebSocket | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const connect = useCallback(() => {
    if (!user) return;
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      // Authenticate this socket connection
      ws.send(JSON.stringify({ type: "AUTH", userId: user.id, role: user.role }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as { type: NotificationType; payload: Record<string, unknown> };
        const handler = handlersRef.current[msg.type];
        if (handler) handler(msg.payload);
      } catch {}
    };

    ws.onclose = () => {
      // Reconnect after 3s if still logged in
      setTimeout(() => {
        if (useAuthStore.getState().user) connect();
      }, 3000);
    };
  }, [user]);

  useEffect(() => {
    connect();
    return () => {
      wsRef.current?.close();
    };
  }, [connect]);
}
