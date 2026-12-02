import type { Config } from "tailwindcss";

/**
 * Design tokens from the approved Tripwise design (Claude Design export).
 * Legacy token names (ink, sea, coral, mint) are remapped to the new palette
 * so the preserved technical diagnostics components match the new look.
 */
const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#F6F2EA",
        paper: "#FBF9F4",
        ink: "#16201B",
        body: "#3E4842",
        muted: "#5B655F",
        forest: { DEFAULT: "#1E5B45", dark: "#154434", soft: "#E3EDE6", glow: "#8FD3AE", mist: "#D9E8DF", ink: "#3E5A4D" },
        line: { DEFAULT: "#E8E2D6", soft: "#EEE8DD", strong: "#DDD6C8", dashed: "#D7CFBF", muted: "#C9C1B1" },
        sand: { DEFAULT: "#EDE8DE", dark: "#E4DED2", deep: "#ECE6DA" },
        sun: { bg: "#FBF3E2", fg: "#6B4A0E" },
        heart: "#D2553A",
        danger: { bg: "#FBE9E3", fg: "#8A2E17", line: "#B8452A" },
        night: "#2B3A33",
        // Legacy names used by the preserved diagnostics components.
        sea: "#1E5B45",
        coral: "#B8452A",
        mint: "#E3EDE6",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "system-ui", "sans-serif"],
        display: ["var(--font-bricolage)", "Bricolage Grotesque", "Inter", "sans-serif"],
      },
      boxShadow: {
        soft: "0 1px 2px rgba(22,32,27,0.06), 0 8px 24px rgba(22,32,27,0.07)",
        lift: "0 2px 4px rgba(22,32,27,.06), 0 18px 40px rgba(22,32,27,.14)",
        float: "0 12px 40px rgba(22,32,27,0.12)",
        panel: "0 2px 4px rgba(22,32,27,0.04), 0 20px 50px rgba(22,32,27,0.08)",
        aside: "0 8px 30px rgba(22,32,27,0.06)",
        pill: "0 6px 18px rgba(22,32,27,0.18)",
        hero: "0 20px 50px rgba(0,0,0,0.25)",
      },
      borderRadius: {
        "4xl": "28px",
      },
      maxWidth: {
        site: "1328px",
      },
    },
  },
  plugins: [],
};

export default config;
