import typography from "@tailwindcss/typography";
/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#090b12",
        panel: "#11141e",
        panel2: "#151927",
        line: "#222738",
        muted: "#8991a7",
        ink: "#edf0f8",
        brand: { DEFAULT: "#9b82ff", dark: "#7355e8", soft: "#302753" },
        ok: "#5dd6a0",
        warn: "#ffb36b",
        bad: "#ff6b81",
        info: "#73a7ff",
      },
      fontFamily: {
        sans: ["'DM Sans'", "system-ui", "sans-serif"],
        display: ["'Space Grotesk'", "'DM Sans'", "sans-serif"],
        mono: ["'JetBrains Mono'", "Consolas", "monospace"],
      },
    },
  },
  plugins: [typography],
};
