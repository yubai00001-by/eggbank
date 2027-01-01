import { channels, hash, midnight } from "./grants.js";
import { nonce } from "./crypto.js";
const encoder = new TextEncoder();
const allowed = new Set([
  "model",
  "messages",
  "stream",
  "stream_options",
  "temperature",
  "top_p",
  "max_tokens",
  "max_completion_tokens",
  "presence_penalty",
  "frequency_penalty",
  "stop",
  "seed",
  "n",
  "tools",
  "tool_choice",
  "parallel_tool_calls",
  "response_format",
]);
async function readJson(body, max) {
  const reader = body.getReader(),
    decoder = new TextDecoder();
  let bytes = 0,
    text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((bytes += value.length) > max) {
      await reader.cancel();
      throw RangeError();
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}
function responsePart(data, model, id, stream) {
  if (
    data.error ||
    !Array.isArray(data.choices) ||
    (!stream && !data.choices.length)
  )
    throw Error();
  const key = stream ? "delta" : "message";
  const choices = data.choices.map((x) => {
    const m = x[key];
    if (!m || typeof m !== "object") throw Error();
    const value = {};
    if (m.role === "assistant") value.role = "assistant";
    if (typeof m.content === "string" || m.content === null)
      value.content = m.content;
    if (typeof m.reasoning_content === "string")
      value.reasoning_content = m.reasoning_content;
    if (Array.isArray(m.tool_calls))
      value.tool_calls = m.tool_calls.map((t) => ({
        type: "function",
        index: Number.isInteger(t.index) ? t.index : undefined,
        id: typeof t.id === "string" ? t.id : undefined,
        function: {
          name:
            typeof t.function?.name === "string" ? t.function.name : undefined,
          arguments:
            typeof t.function?.arguments === "string"
              ? t.function.arguments
              : undefined,
        },
      }));
    return {
      index: 0,
      [key]: value,
      finish_reason: [
        "length",
        "stop",
        "tool_calls",
        "content_filter",
      ].includes(x.finish_reason)
        ? x.finish_reason
        : null,
    };
  });
  const usage = data.usage
    ? Object.fromEntries(
        ["total_tokens", "prompt_tokens", "completion_tokens"]
          .filter(
            (k) => Number.isSafeInteger(data.usage[k]) && data.usage[k] >= 0,
          )
          .map((k) => [k, data.usage[k]]),
      )
    : undefined;
  return {
    id: "chatcmpl-" + id,
    object: stream ? "chat.completion.chunk" : "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices,
    usage,
  };
}
function hasOutput(data, key) {
  return data.choices.some((choice) => {
    const m = choice[key];
    return (
      m.content?.trim() || m.tool_calls?.some((t) => t.function.name?.trim())
    );
  });
}
// A reservation and every quota check run in one SQLite write statement.
const reserve = `insert into relay_calls(id,asset,channel,started,state,dedup,billing)
 select ?1,g.asset,g.channel,?2,'active',?3,coalesce((select billing from relay_pauses where channel=g.channel),'output') from relay_grants g
 where digest=?4 and revoked=0 and expires>?2 and not exists(select 1 from relay_pauses where channel=g.channel and paused!=0)
 and not exists(select 1 from vault v join reviews r on r.pool=v.pool and r.uid=v.winner where v.id=g.asset and r.status in ('held','appeal'))
 and coalesce((select used from relay_daily where day=?5 and scope='site'),0)<?6
 and coalesce((select used from relay_daily where day=?5 and scope='channel:'||g.channel),0)<?7
 and coalesce((select used from relay_daily where day=?5 and scope='asset:'||g.asset),0)<g.daily
 and (select count(*) from relay_calls where channel=g.channel and state='active' and started>?8)<?9
 and not exists(select 1 from relay_calls where asset=g.asset and state='active' and started>?8)
 on conflict(dedup) do nothing returning billing`;
export async function gateway(r, e, ctx, send = fetch) {
  const id = nonce(16),
    headers = { "cache-control": "private, no-store", "x-request-id": id };
  const error = (status, code, message) =>
    Response.json(
      {
        error: {
          message,
          type: status === 429 ? "rate_limit_error" : "relay_error",
          code,
          param: null,
        },
      },
      { status, headers },
    );
  const q = (s, ...p) => e.DB.prepare(s).bind(...p);
  let active = false,
    sent = false,
    output = false,
    dispatch = false,
    controller,
    timer,
    tokens = null,
    done;
  const finish = (state) => {
    if (!active) return done;
    if (state !== "ok")
      state = sent && (dispatch || output) ? "charged_error" : "refund";
    active = false;
    clearTimeout(timer);
    controller?.abort();
    done = q(
      "update relay_calls set state=?,tokens=? where id=? and state=?",
      state,
      tokens,
      id,
      "active",
    ).run();
    ctx?.waitUntil(done);
    return done;
  };
  try {
    const url = new URL(r.url),
      models = url.pathname === "/v1/models";
    if (
      url.search ||
      !(
        (models && r.method === "GET") ||
        (url.pathname === "/v1/chat/completions" && r.method === "POST")
      )
    )
      return error(404, "not_found", "接口未开放");
    const key = r.headers
      .get("authorization")
      ?.match(/^Bearer (sk-egg-[A-Za-z0-9_-]{43})$/i)?.[1];
    const bad = () => error(401, "invalid_key", "密钥无效或已过期");
    if (!key) return bad();
    const digest = await hash(key);
    const g = await q(
      `select g.*,v.donor from relay_grants g join vault v on v.id=g.asset join pools p on v.pool=p.id where digest=? and revoked=0 and expires>? and p.status='settled' and v.first_view is not null and not exists(select 1 from reviews where pool=v.pool and uid=v.winner and status in ('held','appeal')) and not exists(select 1 from relay_pauses where channel=g.channel and paused!=0)`,
      digest,
      Date.now(),
    ).first();
    if (!g) return bad();
    const c = channels(e).find(
      (x) =>
        x.id === g.channel &&
        x.owner === g.donor &&
        x.ready &&
        Object.hasOwn(x.models, g.model),
    );
    if (!c) return error(503, "channel_offline", "渠道不可用");
    if (models) {
      const minute = Math.floor(Date.now() / 60000);
      if (
        !(await q(
          "insert into rates values(?,1,?) on conflict(bucket) do update set n=n+1 where n<60 returning n",
          "relay:" + g.asset + ":" + minute,
          Date.now() + 120000,
        ).first())
      )
        return error(429, "model_rate", "模型查询过于频繁");
      return Response.json(
        {
          object: "list",
          data: [
            { id: g.model, object: "model", created: 0, owned_by: "eggbank" },
          ],
        },
        { headers },
      );
    }
    if (
      r.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
    )
      return error(400, "content_type", "需要 JSON");
    let b;
    try {
      b = await readJson(r.body, 1048576);
    } catch (ex) {
      return error(
        ex instanceof RangeError ? 413 : 400,
        "bad_json",
        "请检查请求大小和格式",
      );
    }
    if (b?.model !== g.model) return error(403, "model_denied", "模型未获授权");
    if (
      Object.keys(b).some((k) => !allowed.has(k)) ||
      !Array.isArray(b.messages) ||
      !b.messages.length ||
      b.messages.some(
        (m) =>
          !["system", "developer", "user", "assistant", "tool"].includes(
            m?.role,
          ) ||
          !(
            typeof m.content === "string" ||
            (m.role === "assistant" && Array.isArray(m.tool_calls)) ||
            (c.images &&
              Array.isArray(m.content) &&
              m.content.every(
                (p) =>
                  (p?.type === "text" && typeof p.text === "string") ||
                  (p?.type === "image_url" &&
                    /^data:image[/](png|jpeg|webp);base64,/.test(
                      p.image_url?.url,
                    )),
              ))
          ),
      ) ||
      ("n" in b && b.n !== 1) ||
      ("stream" in b && typeof b.stream !== "boolean") ||
      (!c.tools &&
        (b.tools ||
          b.tool_choice ||
          b.parallel_tool_calls ||
          b.messages.some((m) => m.tool_calls || m.role === "tool")))
    )
      return error(400, "invalid_request", "请求字段或模型能力不支持");
    const cap = c.maxOutput || 4096,
      limit = b.max_completion_tokens ?? b.max_tokens ?? cap;
    if (
      !Number.isSafeInteger(limit) ||
      limit <= 0 ||
      limit > cap ||
      ("max_tokens" in b && "max_completion_tokens" in b)
    )
      return error(400, "output_limit", "请检查输出上限");
    if (!("max_completion_tokens" in b)) b.max_tokens = limit;
    else b.max_completion_tokens = limit;
    b.model = c.models[g.model];
    const idem = r.headers.get("idempotency-key");
    if (idem !== null && (!idem || idem.length > 128))
      return error(400, "bad_idempotency_key", "请求标识无效");
    const dedup = idem ? await hash(g.asset + ":" + idem) : null;
    const now = Date.now(),
      site = Number(e.RELAY_SITE_DAILY || 10000);
    if (!Number.isSafeInteger(site) || site < 1)
      return error(503, "site_paused", "全站暂停");
    const result = await q(
      reserve,
      id,
      now,
      dedup,
      digest,
      midnight(now),
      site,
      c.daily,
      now - 130000,
      c.parallel,
    ).run();
    if (!result.meta.changes) {
      if (
        dedup &&
        (await q("select id from relay_calls where dedup=?", dedup).first())
      )
        return error(409, "duplicate", "重复请求");
      return error(429, "quota_or_concurrency", "额度已用完或并发已满");
    }
    active = true;
    dispatch = result.results[0].billing === "dispatch";
    headers["x-relay-billing"] = result.results[0].billing;
    const fee = dispatch ? "已按转发计次" : "本次未扣次数";
    controller = new AbortController();
    timer = setTimeout(() => {
      finish("unknown");
    }, 120000);
    if (r.signal.aborted) {
      await finish("refund");
      return error(408, "cancelled", "请求取消");
    }
    r.signal.addEventListener("abort", () => finish("unknown"), { once: true });
    sent = true;
    const upstream = await send(c.base + "/chat/completions", {
      method: "POST",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + e[c.secret],
      },
      body: JSON.stringify(b),
    });
    if (!upstream.ok) {
      await finish("failed");
      return error(
        upstream.status === 429 ? 429 : 502,
        "upstream_rejected",
        "上游请求失败，" + fee,
      );
    }
    if (!b.stream) {
      const result = responsePart(
        await readJson(upstream.body, 8388608),
        g.model,
        id,
        false,
      );
      tokens = result.usage?.total_tokens ?? null;
      if (!hasOutput(result, "message")) {
        await finish("refund");
        return error(502, "empty_output", "上游未返回有效内容，" + fee);
      }
      await finish("ok");
      return Response.json(result, { headers });
    }

    const reader = upstream.body.getReader(),
      decoder = new TextDecoder();
    let pending = "",
      fields = [],
      size = 0;
    const emit = (data) => encoder.encode("data: " + data + "\n\n");
    return new Response(
      new ReadableStream({
        async pull(out) {
          try {
            while (active) {
              const pos = pending.indexOf("\n");
              if (pos < 0) {
                const { done, value } = await reader.read();
                if (done) throw Error();
                pending += decoder.decode(value, { stream: true });
                if (pending.length > 1048576) throw Error();
                continue;
              }
              const line = pending.slice(0, pos).trimEnd();
              pending = pending.slice(pos + 1);
              if (line) {
                if (line.startsWith("data:")) {
                  size += line.length;
                  if (size > 1048576) throw Error();
                  fields.push(line.slice(5).trimStart());
                }
                continue;
              }
              if (!fields.length) continue;
              const raw = fields.join("\n");
              fields = [];
              size = 0;
              if (raw === "[DONE]") {
                if (!output) {
                  await finish("refund");
                  out.enqueue(
                    emit(
                      JSON.stringify({
                        error: {
                          code: "empty_output",
                          message: "上游未返回有效内容，" + fee,
                        },
                      }),
                    ),
                  );
                  out.close();
                  return;
                }
                await finish("ok");
                out.enqueue(emit("[DONE]"));
                out.close();
                return;
              }
              const data = responsePart(JSON.parse(raw), g.model, id, true);
              if (hasOutput(data, "delta")) output = true;
              tokens = data.usage?.total_tokens ?? tokens;
              out.enqueue(emit(JSON.stringify(data)));
              return;
            }
            throw Error();
          } catch {
            await finish("unknown");
            out.error(Error("中转流中断"));
          }
        },
        async cancel() {
          await finish("unknown");
          await reader.cancel().catch(() => {});
        },
      }),
      {
        headers: {
          ...headers,
          "content-type": "text/event-stream; charset=utf-8",
        },
      },
    );
  } catch {
    await finish("unknown")?.catch(() => {});
    return error(502, "relay_error", "中转暂不可用");
  }
}
