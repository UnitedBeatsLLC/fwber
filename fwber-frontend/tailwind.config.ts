import type { Config } from 'tailwindcss'

const config: Config = {
  darkMode: 'class',
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-geist-mono)', 'monospace'],
      },
      animation: {
        'gradient-x': 'gradient-x 3s ease infinite',
        blob: 'blob 7s infinite',
        'gradient-chaos': 'gradient-chaos 1s ease infinite',
      },
      keyframes: {
        'gradient-x': {
          '0%, 100%': {
            'background-size': '200% 200%',
            'background-position': 'left center',
          },
          '50%': {
            'background-size': '200% 200%',
            'background-position': 'right center',
          },
        },
        'gradient-chaos': {
          '0%': {
            'background-size': '200% 200%',
            'background-position': 'left top',
          },
          '25%': {
            'background-size': '200% 200%',
            'background-position': 'right bottom',
          },
          '50%': {
            'background-size': '200% 200%',
            'background-position': 'left bottom',
          },
          '75%': {
            'background-size': '200% 200%',
            'background-position': 'right top',
          },
          '100%': {
            'background-size': '200% 200%',
            'background-position': 'left top',
          },
        },
        blob: {
          '0%': {
            transform: 'translate(0px, 0px) scale(1)',
          },
          '33%': {
            transform: 'translate(30px, -50px) scale(1.1)',
          },
          '66%': {
            transform: 'translate(-20px, 20px) scale(0.9)',
          },
          '100%': {
            transform: 'translate(0px, 0px) scale(1)',
          },
        },
      },
    },
  },
  // v2.3.160: the @tailwindcss/aspect-ratio plugin is NOT loaded here.
  // It is a Tailwind-v2-era plugin (v0.4.2) running against
  // tailwindcss 3.4, and loading it suppresses the core aspect-*
  // utilities — the built CSS contained no .aspect-square rule at
  // all, so every aspect-square cell (PhotoRevealGate's direct photo
  // cells among them) collapsed to zero height and its image never
  // painted. A/B-proven Dec 24, 2026 (same input, plugin on/off) in
  // mining/validation-microfix3-2026-12-24/report.md. Nothing in the
  // source uses the plugin's aspect-w-*/aspect-h-* classes, so
  // removing it changes nothing else. Pinned in
  // lib/__tests__/profile-self-guard.test.ts — do not re-add it.
  plugins: [],
}

export default config
