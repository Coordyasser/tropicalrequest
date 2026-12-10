import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    // Mesmo encaminhamento do vercel.json, para os webhooks do n8n funcionarem em dev
    proxy: {
      "/api/n8n/nova": {
        target: "https://n8n-webhook.72.60.7.155.sslip.io",
        changeOrigin: true,
        rewrite: () => "/webhook/8ca0b57f-4a07-41e9-8f90-7839821235ed",
      },
      "/api/n8n/aprovacao": {
        target: "https://n8n-webhook.72.60.7.155.sslip.io",
        changeOrigin: true,
        rewrite: () => "/webhook/06bec45c-a4a9-4bdc-a4cd-a9c1fb64247d",
      },
      // Requisição criada por conta de setor. Não usar "/api/n8n/nova-...":
      // a chave "/api/n8n/nova" casa com qualquer caminho que comece por ela.
      "/api/n8n/setor": {
        target: "https://n8n-webhook.72.60.7.155.sslip.io",
        changeOrigin: true,
        rewrite: () => "/webhook/7ad56a0c-b376-45d1-8b55-286b4223912a",
      },
    },
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
