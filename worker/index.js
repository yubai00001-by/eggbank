import handler from "vinext/server/fetch-handler";
import { api, runCronJob } from "./api.js";
import { gateway } from "./gateway.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const local =
      import.meta.env.DEV &&
      env.LOCAL_MOCK === "true" &&
      url.origin === "http://127.0.0.1:5173";
    if (url.pathname.startsWith("/v1/")) {
      if (!local && env.LOCAL_MOCK === "true")
        return new Response(null, { status: 404 });
      return gateway(request, env, ctx, fetch);
    }
    if (url.pathname.startsWith("/bank/")) {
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
