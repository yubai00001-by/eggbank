export function bundle(b, fail) {
  const info = {};
  for (const [k, n] of Object.entries({
    baseUrl: 512,
    models: 200,
    validity: 100,
    instructions: 600,
  })) {
    const v = b[k] ?? "";
    if (typeof v !== "string" || v.length > n)
      fail("接口或使用说明格式错误，请检查长度");
    if (v.trim()) info[k] = v.trim();
  }
  if (info.baseUrl) {
    let u;
    try {
      u = new URL(info.baseUrl);
    } catch {}
    if (
      !u ||
      u.protocol !== "https:" ||
      !/^https:\/\/[^/]/i.test(info.baseUrl) ||
      u.username ||
      u.password ||
      /[?#@\\\s]/.test(info.baseUrl)
    )
      fail("接口地址请填写完整 HTTPS 网址，不含账号、参数或锚点");
  }
  return info;
}
// 旧版每枚 Key 均不含换行，保留原始 Key 作为去重依据。
export function pack(code, info) {
  return Object.keys(info).length ? code + "\n" + JSON.stringify(info) : code;
}
export function unpack(value) {
  const [plain, data] = value.split("\n");
  return { plain, info: data ? JSON.parse(data) : {} };
}
