"use client";

import { useAuth } from "@clerk/nextjs";
import { createClient } from "@supabase/supabase-js";
import { useEffect, useEffectEvent, useState } from "react";
import { PROGRESS_EVENT } from "@/lib/data/progress";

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
  /** Refused, cut off or closed. Joining again is already under way. */
  | { state: "down"; reason: string };

// Waits before joining again after a channel was closed or couldn't be
// joined, growing each time and reset by a join that holds.
const REJOIN_AFTER_MS = [1_000, 2_000, 5_000, 10_000];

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
    // Set by the cleanup. A channel this run opened can still call back after
    // it, and must not speak for the page any more.
    let stopped = false;
    let attempts = 0;
    let rejoin: ReturnType<typeof setTimeout> | undefined;

    // A client of its own each time, so a channel left by the previous run of
    // this effect can never be the one this run joins.
    const client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      // Asked again on every heartbeat, and a new token is sent to the open
      // channel. With no token it throws, and the client keeps the one it
      // has: sent nothing, the server would take the publishable key instead,
      // refuse the channel as anonymous and close it.
      accessToken: async () => {
        const current = await token();
        if (current === null) throw new Error("not signed in");
        return current;
      },
    });

    function down(reason: string) {
      setConnection({ state: "down", reason });
      clearTimeout(rejoin);
      rejoin = setTimeout(join, REJOIN_AFTER_MS[Math.min(attempts, REJOIN_AFTER_MS.length - 1)]);
      attempts += 1;
    }

    async function join() {
      if (stopped) return;
      // The token goes with the join itself. Subscribing before it's in hand
      // sends the join anonymously, and the policies refuse it.
      let current: string | null;
      try {
        current = await token();
      } catch (error) {
        if (!stopped) down(error instanceof Error ? error.message : String(error));
        return;
      }
      if (stopped) return;
      if (current === null) return down("not signed in");
      await client.realtime.setAuth(current);
      if (stopped) return;

      client
        .channel(topic, { config: { private: true } })
        .on("broadcast", { event: PROGRESS_EVENT }, ({ payload }: { payload: unknown }) => {
          if (!stopped) message(payload);
        })
        .subscribe((status, error) => {
          if (stopped) return;
          switch (status) {
            case "SUBSCRIBED":
              attempts = 0;
              setConnection({ state: "live" });
              joined();
              break;
            // The client joins again on its own after these two.
            case "CHANNEL_ERROR":
              setConnection({ state: "down", reason: error?.message ?? "the channel was closed with an error" });
              break;
            case "TIMED_OUT":
              setConnection({ state: "down", reason: "joining the channel timed out" });
              break;
            // The server closed it, as it does when it refuses a renewed
            // token. Nothing joins a closed channel again, so this does.
            case "CLOSED":
              down("the channel was closed");
              break;
          }
        });
    }

    void join();
    return () => {
      stopped = true;
      clearTimeout(rejoin);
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
