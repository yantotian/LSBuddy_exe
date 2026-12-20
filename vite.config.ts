import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

const base = process.env.PAGES_BASE || "/";

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      strategies: "generateSW",
      filename: "sw.js",
      injectRegister: false,
      devOptions: {
        enabled: false,
      },
      manifest: {
        id: base,
        name: "LexStudious PH - Philippine Law Study Buddy",
        short_name: "LexStudious",
        description:
          "Offline-first Philippine law study assistant for case digests, study notes, flashcards, tasks and examinations.",
        start_url: base,
        scope: base,
        display: "standalone",
        display_override: ["standalone", "minimal-ui"],
        orientation: "any",
        background_color: "#FAFAF8",
        theme_color: "#8B1E1E",
        dir: "ltr",
        lang: "en-US",
        categories: ["education", "productivity"],
        icons: [
          {
            src: "icons/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icons/maskable-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icons/maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,webmanifest,woff2,ttf}"],
        cleanupOutdatedCaches: true,
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
         skipWaiting: false,
         clientsClaim: false,
      },
      includeAssets: [
        "favicon.ico",
        "favicon.png",
        "icons/apple-touch-icon.png",
        "icons/maskable-192.png",
        "icons/maskable-512.png",
      ],
    }),
  ],
  resolve: {
    alias: {
      "@": process.cwd().replace(/\\/g, "/") + "/src",
    },
  },
  server: {
    port: 7700,
    strictPort: true,
    // Local backend (server/index.js) — Express + SQLite.
    proxy: {
      "/api": {
        target: "http://localhost:7777",
        changeOrigin: true,
      },
    },
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
  },
  build: {
    chunkSizeWarningLimit: 1000,
    cssCodeSplit: false,
    rolldownOptions: {
      checks: {
        bundlerTimings: false,
      },
    },
  },
});
