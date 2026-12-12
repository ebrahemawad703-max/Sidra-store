import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        olive:  { DEFAULT: '#4a5a23', dark: '#3a4719', light: '#6b7d3a' },   // Dark Olive Green
        forest: { DEFAULT: '#14452f', deep: '#0e3322', light: '#1f6144' },   // Deep Forest Green
        beige:  { DEFAULT: '#f5f0e1', dark: '#e8dfc7' },                      // Beige / Off-white
      },
      fontFamily: { sans: ['var(--font-cairo)', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
export default config;
