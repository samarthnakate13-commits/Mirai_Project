/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        cream: "#F3EEE3",
        ink: "#111111",
        orange: {
          DEFAULT: "#D9541E",
          brand: "#D9541E",
          hover: "#BF4615",
        },
        border: "#E3DCCB",
        inputFill: "#FAF7F0",
        muted: "#6B665C",
      },
      fontFamily: {
        heading: ["'Inter Tight'", "sans-serif"],
        ui: ["'Inter'", "sans-serif"],
        serif: ["'Instrument Serif'", "Georgia", "serif"],
        card: ["'DM Sans'", "sans-serif"],
        brand: ["'Cormorant Garamond'", "Georgia", "serif"],
      },
    },
  },
  plugins: [],
};

