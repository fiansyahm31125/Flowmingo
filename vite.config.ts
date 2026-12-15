import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // mcp/tools.json (outside the frontend root) is shared by the UI, the Rust server and the stdio bridge.
  server: { fs: { allow: [".."] } },
});
