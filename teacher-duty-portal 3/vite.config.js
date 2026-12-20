import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: {
    // Changes on every build; used to version the service worker (see src/main.jsx).
    __BUILD_ID__: JSON.stringify(Date.now().toString(36)),
  },
  server: { port: 5173 },
});
