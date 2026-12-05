import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // target: 'http://localhost:5001',
        target: 'https://buildingjunctionbilling.onrender.com',
        // target: "https://collage.vaisacademy.com/",
        changeOrigin: true,
      },
    },
  },
});

