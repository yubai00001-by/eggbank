import handler from "vinext/server/fetch-handler";
import { api, runCronJob } from "./api.js";

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/bank/")) {
      const local =
        import.meta.env.DEV &&
        env.LOCAL_MOCK === "true" &&
        new URL(request.url).origin === "http://127.0.0.1:5173";
      return api(request, env, local);
    }
    return handler.fetch(request, env, ctx);
  },
  async scheduled(event, e) {
    const now = event?.scheduledTime || Date.now();
    const mode = !event?.scheduledTime ? "cleanup" : "auto";
    await runCronJob(e, { now, mode }).catch((err) => {
      if (mode === "cleanup") throw err;
    });
  },
};
