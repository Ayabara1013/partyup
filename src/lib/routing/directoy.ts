export const dirHref = {
    discover: `/discover`,
    home: `/home`,
    // Direct messages (fableUpdates2 task 97): your conversations, and one open beside them
    messages: {
        root: `/messages`,
        with: (conversationId: string) => `/messages?c=${encodeURIComponent(conversationId)}`,
        // "Message" on the Friends page and on a player card: the page opens the conversation with them
        to: (userId: string) => `/messages?to=${encodeURIComponent(userId)}`,
    },
    games: {
        root: `/games/your-games`,
        create: `/games/create`,
        // The hosted address when NEXT_PUBLIC_SITE_URL is set (so a link copied on localhost still points to the live
        // site), else the page's own address (call it in the browser only)
        inviteLink: (inviteCode: string) =>
            `${process.env.NEXT_PUBLIC_SITE_URL ?? window.location.origin}/games/invite/${inviteCode}`,
        play: (gameId: string) => `/play/${gameId}`,
        edit: (gameId: string) => `/games/edit/${gameId}`,
    },
    user: {
        profile: `/user/profile`,
        signin: `/auth/login`,
        settings: `/user/settings`,
        emotes: `/user/emotes`, // Your Emotes (fableUpdates2 task 95)
        friends: `/user/friends`, // Friends (fableUpdates2 task 96)
    },
} as const;