/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          teal: '#0B3438',
          'teal-light': '#134B51',
          'teal-dark': '#062023',
          orange: '#E85D22',
          'orange-hover': '#D14B13',
          'orange-light': '#FCECE5',
          sand: '#EED9C4',
          emerald: '#16A34A',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Cairo', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
