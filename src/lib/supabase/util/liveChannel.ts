import type {RealtimeChannel} from "@supabase/supabase-js";
import {supabase} from "@/lib/supabase/client/client";

// A live (Realtime) subscription that comes back by itself (fableUpdates2 task 38). The library rejoins a channel after
// an error or a dropped connection, but a channel the server closes (for example once a hidden tab's token has
// expired) is removed for good, and its events stop. This builds it again with a fresh token: after a wait that grows
// with each try, and at once when the tab is shown again or the network comes back.

export type LiveHandle = { close: () => void };

export type LiveOptions = {
    // Each time the channel is joined: `again` is false the first time, true after a rejoin or a rebuild
    onSubscribed?: (again: boolean) => void;
};

// The wait before each rebuild: 1, 2, 5 and 10 seconds, then every 30 (from the start again once a channel is joined)
const REBUILD_WAIT_MS = [1000, 2000, 5000, 10000, 30000];

// `build` makes the channel with its listeners, not yet subscribed; it is called again for every rebuild
export function openLive(build: () => RealtimeChannel, {onSubscribed}: LiveOptions = {}): LiveHandle {
    let channel: RealtimeChannel | null = null; // null while a rebuild is under way, and once closed
    let stopped = false;
    let rebuilding = false;
    let joinedBefore = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const subscribe = () => {
        if (stopped) return;
        const current = build();
        channel = current;
        current.subscribe((status) => {
            // A channel this handle has let go of (closed, or replaced) no longer counts
            if (stopped || channel !== current) return;
            if (status === `SUBSCRIBED`) {
                tries = 0;
                const again = joinedBefore;
                joinedBefore = true;
                onSubscribed?.(again);
            } else if (status === `CLOSED`) {
                schedule();
            }
            // CHANNEL_ERROR and TIMED_OUT: the library rejoins by itself
        });
    };

    // A new channel in place of the old one. setAuth() without a token takes the session's (renewing an expired one)
    // and goes back to fetching it on every heartbeat.
    const rebuild = async () => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (stopped || rebuilding) return;
        rebuilding = true;
        const old = channel;
        channel = null;
        try {
            if (old) await supabase.removeChannel(old);
            await supabase.realtime.setAuth();
        } catch {
            // Built again anyway: if it can't join, it closes and the next try waits longer
        } finally {
            rebuilding = false;
        }
        subscribe();
    };

    const schedule = () => {
        if (stopped || rebuilding || timer) return;
        const wait = REBUILD_WAIT_MS[Math.min(tries, REBUILD_WAIT_MS.length - 1)];
        tries += 1;
        timer = setTimeout(() => void rebuild(), wait);
    };

    // Shown again, or back online: a channel that has closed, or is waiting to be built again, comes back now
    const reviveNow = () => {
        if (!stopped && (!channel || channel.state === `closed`)) void rebuild();
    };
    const onVisibility = () => {
        if (document.visibilityState === `visible`) reviveNow();
    };
    document.addEventListener(`visibilitychange`, onVisibility);
    window.addEventListener(`online`, reviveNow);

    subscribe();

    return {
        close: () => {
            if (stopped) return;
            stopped = true;
            if (timer) clearTimeout(timer);
            timer = null;
            document.removeEventListener(`visibilitychange`, onVisibility);
            window.removeEventListener(`online`, reviveNow);
            const old = channel;
            channel = null;
            if (old) void supabase.removeChannel(old);
        },
    };
}
