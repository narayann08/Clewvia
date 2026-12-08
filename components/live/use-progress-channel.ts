"use client";

import { useAuth } from "@clerk/nextjs";
import { createClient } from "@supabase/supabase-js";
import { useEffect, useEffectEvent, useState } from "react";
import { PROGRESS_EVENT } from "@/lib/progress";

// Joins one of the database's progress channels and hands over what it
// publishes. Nothing is read on a timer: the database says when a stage moves.
//
// The socket is opened with the signed-in member's Clerk token, as the
// database client on the server is, so the channel policies decide what may
// be joined exactly as the row policies decide what may be read. The values
// below are the public ones, written into the page when it's built; the
// server checked at boot that they're set.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export type Connection =
  | { state: "joining" }
  | { state: "live" }
  /** Refused or cut off. The client keeps trying to join again on its own. */
  | { state: "down"; reason: string };

export function useProgressChannel(
  topic: string,
  /** Each message, unchecked: it arrived over a socket. */
  onMessage: (payload: unknown) => void,
  /**
   * Each time the channel is joined, the first time and after every
   * reconnect. Whatever was published while not joined is gone, so this is
   * where to read the current state once.
   */
  onJoined: () => void,
): Connection {
  const { getToken } = useAuth();
  const [connection, setConnection] = useState<Connection>({ state: "joining" });

  const token = useEffectEvent(() => getToken());
  const message = useEffectEvent(onMessage);
  const joined = useEffectEvent(onJoined);

  useEffect(() => {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY weren't set when this page was built.");
    }
    // A client of its own each time, so a channel left by the previous run of
    // this effect can never be the one this run joins.
    const client = createClient(SUPABASE_URL, SUPABASE_KEY, { accessToken: () => token() });
    client
      .channel(topic, { config: { private: true } })
      .on("broadcast", { event: PROGRESS_EVENT }, ({ payload }: { payload: unknown }) => message(payload))
      .subscribe((status, error) => {
        switch (status) {
          case "SUBSCRIBED":
            setConnection({ state: "live" });
            joined();
            break;
          case "CHANNEL_ERROR":
            setConnection({ state: "down", reason: error?.message ?? "the channel was closed with an error" });
            break;
          case "TIMED_OUT":
            setConnection({ state: "down", reason: "joining the channel timed out" });
            break;
          case "CLOSED":
            break;
        }
      });
    return () => {
      void client.removeAllChannels();
    };
  }, [topic]);

  return connection;
}

/** One line saying whether the page is live, and why not when it isn't. */
export function connectionText(connection: Connection): string {
  switch (connection.state) {
    case "joining":
      return "Connecting for live updates…";
    case "live":
      return "Live";
    case "down":
      return `Not updating live: ${connection.reason}. Retrying.`;
  }
}
