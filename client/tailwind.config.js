/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace']
      },
      colors: {
        lavender: {
          50: '#FAF7FF',
          100: '#F2ECFF',
          200: '#E6D9FF',
          300: '#D9C5FF',
          400: '#C9AEFF',
          500: '#B79AFF'
        }
      },
      keyframes: {
        reactionFloat: {
          '0%': { opacity: '0', transform: 'translateY(12px) scale(0.75)' },
          '15%': { opacity: '1', transform: 'translateY(-10px) scale(1.12)' },
          '80%': { opacity: '0.9', transform: 'translateY(-120px) scale(1)' },
          '100%': { opacity: '0', transform: 'translateY(-170px) scale(0.85)' }
        }
      },
      animation: {
        'reaction-float': 'reactionFloat 2.1s cubic-bezier(0.22, 1, 0.36, 1) forwards'
      }
    }
  },
  plugins: []
};
