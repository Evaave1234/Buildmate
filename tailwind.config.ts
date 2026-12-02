import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#1c2430", soft: "#4a5565", faint: "#8a94a3" },
        brand: { DEFAULT: "#d9771e", dark: "#b45f12", soft: "#fdf1e4" },
        navy: { DEFAULT: "#16202d", light: "#223044" },
      },
      fontFamily: { sans: ["var(--font-sans)", "system-ui", "sans-serif"] },
    },
  },
  plugins: [],
} satisfies Config;
