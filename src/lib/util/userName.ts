// A person's name (fableUpdates2 task 91): 2 to 32 letters (A-Z), digits or _, and no one else's whatever its
// capitals. The database holds the same rule (check user_name_check, unique index user_name_lower_key) and its function
// set_my_name says in words which one a name broke, and refuses a second change within a week.
export const USER_NAME_RE = /^[A-Za-z0-9_]{2,32}$/;
export const USER_NAME_MAX = 32;
export const USER_NAME_RULE = `2 to 32 letters (A-Z), digits or _`;

// How long a name stays after a change (set_my_name)
const NAME_CHANGE_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

// When a name changed at `changedAt` can change again; null when it can now (never changed, or a week has passed).
// The database's time has microseconds, cut to milliseconds so every browser reads it; one that still can't be read
// counts as just now (the field stays locked; the database decides).
export function nextNameChange(changedAt: string | null | undefined, now = Date.now()): Date | null {
    if (!changedAt) return null;
    const changed = new Date(changedAt.replace(/(\.\d{3})\d+/, `$1`)).getTime();
    const next = new Date((Number.isNaN(changed) ? now : changed) + NAME_CHANGE_WAIT_MS);
    return next.getTime() > now ? next : null;
}
