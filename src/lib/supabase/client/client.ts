import {createBrowserClient} from '@supabase/ssr'

// realtime.worker: Realtime's heartbeats run in a Web Worker, which browsers throttle less than a hidden tab's timers,
// so a tab in the background keeps its live connection (fableUpdates2 task 38)
export const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {realtime: {worker: true}}
)
