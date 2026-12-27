// Cloudflare's `workerd` runtime can fail to start when its executable lives
// inside a directory tree with hardened ACLs (e.g. a sandboxed workspace): the
// process dies during startup with `CreateDirectory ... 拒绝访问` or
// `std::terminate() called with no exception`, even though the very same
// binary runs fine from a temp folder.
//
// On Windows we therefore stage a copy of the binary under the user's temp
// directory and point Miniflare at it through MINIFLARE_WORKERD_PATH. On other
// platforms this is a no-op.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export async function ensureWorkerdPath() {
  if (process.env.MINIFLARE_WORKERD_PATH) return process.env.MINIFLARE_WORKERD_PATH;
  if (process.platform !== "win32") return undefined;
  const mod = (await import("workerd")).default;
  const bundledPath = mod.default;
  const version = mod.version;
  const target = path.join(
    os.tmpdir(),
    "eggbank-workerd",
    `workerd-${version}.exe`,
  );
  try {
    const bundled = fs.statSync(bundledPath);
    const cached = fs.existsSync(target) ? fs.statSync(target) : null;
    if (!cached || cached.size !== bundled.size) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(bundledPath, target);
    }
  } catch (err) {
    console.warn(
      "[workerd] 无法把运行时复制到临时目录，将直接使用原路径：" +
        (err?.message || err),
    );
    return undefined;
  }
  process.env.MINIFLARE_WORKERD_PATH = target;
  return target;
}
