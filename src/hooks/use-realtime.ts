"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { PostResponse } from "@/app/api/realtime/types";
import {
  ACCESS_ENDED,
  type ClientFrame,
  ServerFrame,
} from "@/lib/realtime-model";

const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 30_000;

/**
 * A connection to the live calls while `on`, as the caller of `call` or, with
 * none, as the team. It gets a new pass and connects again when it drops,
 * waiting longer each time. Without a server, the page works as before.
 */
export function useRealtime({
  on,
  call,
  onFrame,
}: {
  on: boolean;
  call?: string;
  onFrame: (frame: ServerFrame) => void;
}) {
  const [connected, setConnected] = useState(false);
  const socket = useRef<WebSocket>(undefined);
  const latest = useRef(onFrame);
  useEffect(() => {
    latest.current = onFrame;
  }, [onFrame]);

  useEffect(() => {
    if (!on) return;
    let over = false;
    let wait = FIRST_WAIT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function again() {
      if (over) return;
      timer = setTimeout(connect, wait);
      wait = Math.min(wait * 2, LONGEST_WAIT_MS);
    }
    async function connect() {
      let pass: PostResponse;
      try {
        const response = await fetch("/api/realtime", {
          method: "POST",
          body: JSON.stringify({ call }),
        });
        if (response.status === 401 || response.status === 403) return;
        pass = PostResponse.parse(await response.json());
      } catch {
        return again();
      }
      if (over) return;
      const query = new URLSearchParams({ ticket: pass.ticket });
      const opened = new WebSocket(`${pass.url}?${query}`);
      socket.current = opened;
      opened.onopen = () => {
        if (!over) setConnected(true);
      };
      opened.onmessage = ({ data }) => {
        if (over) return;
        wait = FIRST_WAIT_MS;
        const frame = ServerFrame.safeParse(JSON.parse(String(data)));
        if (frame.success) latest.current(frame.data);
      };
      opened.onclose = ({ code }) => {
        if (over) return;
        setConnected(false);
        if (code !== ACCESS_ENDED) again();
      };
    }
    void connect();
    return () => {
      over = true;
      clearTimeout(timer);
      socket.current?.close(1000);
      socket.current = undefined;
      setConnected(false);
    };
  }, [on, call]);

  /** Whether it went out: false while the connection is down. */
  const send = useCallback((frame: ClientFrame): boolean => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    socket.current.send(JSON.stringify(frame));
    return true;
  }, []);

  return { connected, send };
}
