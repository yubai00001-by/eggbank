import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
export default {
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      inspectorPort: false,
    }),
  ],
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
};
