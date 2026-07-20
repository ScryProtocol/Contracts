/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#0b1020',
          900: '#1a1440',
          800: '#241b4d',
        },
        mint: '#5eead4',
        lilac: '#c4b5fd',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glass: '0 8px 32px rgba(15, 10, 40, 0.35)',
        lift: '0 16px 48px rgba(94, 234, 212, 0.12)',
      },
    },
  },
  plugins: [],
};
