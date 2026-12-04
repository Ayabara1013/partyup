import type {NextConfig} from "next";

const nextConfig: NextConfig = {
    // The play page moved from /games/play to /play (fableUpdates2 task 50), so old links and bookmarks still land on
    // it. Temporary (307), so browsers don't remember it and it can be dropped later.
    async redirects() {
        return [
            {source: `/games/play/:path*`, destination: `/play/:path*`, permanent: false},
        ];
    },
};

export default nextConfig;
