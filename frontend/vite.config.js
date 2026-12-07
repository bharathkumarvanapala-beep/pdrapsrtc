import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/socket.io': { target: 'http://localhost:4000', ws: true },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('react-router') || id.includes('/react/') || id.includes('\\react\\') || id.includes('react-dom')) return 'react-vendor';
          if (id.includes('leaflet') || id.includes('react-leaflet')) return 'leaflet-vendor';
          if (id.includes('recharts')) return 'charts-vendor';
          if (id.includes('d3-') || id.includes('victory-vendor')) return 'd3-vendor';
          if (id.includes('socket.io') || id.includes('engine.io')) return 'socket-vendor';
          if (id.includes('lucide-react')) return 'icons-vendor';
          return undefined;
        },
      },
    },
  },
});
