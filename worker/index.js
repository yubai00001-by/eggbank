import { tick, settleAll } from "./rounds.js";
import handler from "vinext/server/fetch-handler";
import { api } from "./api.js";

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
    const runCleanup =
      !event?.scheduledTime ||
      new Date(event.scheduledTime).getUTCMinutes() % 10 === 0;
    if (runCleanup) {
      await e.DB.batch(
        ["sessions", "oauth_states", "rates", "captcha_state"].map((table) =>
          e.DB.prepare(
            "DELETE FROM " +
              table +
              " WHERE rowid IN (SELECT rowid FROM " +
              table +
              " WHERE until<=? LIMIT 1000)",
          ).bind(Date.now()),
        ),
      );
      await tick(e);
    } else {
      await settleAll(e).catch(() => {});
    }
  },
};
