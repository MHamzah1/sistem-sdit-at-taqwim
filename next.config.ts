import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@neondatabase/serverless", "@electric-sql/pglite"],
  async headers() {
    return [
      {
        // Halaman aktivasi wali memuat token di fragmen URL: jangan kirim referrer ke mana pun.
        source: "/aktivasi",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
    ];
  },
};

export default nextConfig;
