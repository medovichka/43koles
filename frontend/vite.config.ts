import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { compression } from "vite-plugin-compression2";

const api = process.env.VITE_DEV_API ?? "http://localhost:8000";

export default defineConfig({
  plugins: [
    solid(),
    // Brotli-предсжатие статики (раздаётся Caddy с precompressed br)
    compression({ algorithm: "brotliCompress", exclude: [/\.(png|jpe?g|webp|woff2?)$/i], threshold: 1024 }),
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 5173,
    proxy: {
      "/api": api,
      "/files": api,
      "/share": api,
      "/sitemap.xml": api,
    },
  },
  build: {
    target: "es2022",
    sourcemap: false,
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        // Отдельные чанки: картографический движок и uPlot грузятся только на страницах, где они нужны
        manualChunks(id) {
          if (id.includes("node_modules/leaflet")) return "map-engine";
          if (id.includes("node_modules/uplot")) return "chart-engine";
          if (id.includes("node_modules/@tanstack")) return "query";
          if (id.includes("node_modules/@kobalte")) return "kobalte";
          if (id.includes("node_modules/valibot")) return "forms";
        },
      },
    },
  },
});
