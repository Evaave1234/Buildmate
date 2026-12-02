/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    // Keep recently visited pages for 30s so switching back to a tab is instant.
    // Saving anything (server actions call revalidatePath) still refreshes the data.
    staleTimes: { dynamic: 30 },
  },
};

export default nextConfig;
