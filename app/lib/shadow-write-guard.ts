// app/lib/shadow-write-guard.ts — 影の比べの流れで DB の書き込みを送らない fetch の包み（2026-12-06 作業員A・BRAIN_SHADOW_COMPARE 既定 off）
//   switch-stage の入れ物に shadow.readOnly がある流れ（globalThis.__brainShadowReadOnly）だけ、GET・HEAD 以外を送らずに空の配列で返す。
//   通す物: 読み（GET・HEAD）・rpc（読みの関数）・費用の記録（llm_usage_logs＝影の費用を数える）。影でない時は素通し（1字も変わらない）
export function shadowWriteGuard(raw: typeof fetch): typeof fetch {
  return (input, init) => {
    const ro = (globalThis as { __brainShadowReadOnly?: () => boolean }).__brainShadowReadOnly;
    const method = String(init?.method ?? (typeof input === "object" && "method" in (input as Request) ? (input as Request).method : "GET")).toUpperCase();
    if (ro && method !== "GET" && method !== "HEAD" && ro()) {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (!/\/rest\/v1\/rpc\//.test(url) && !/\/rest\/v1\/llm_usage_logs(?:\?|$)/.test(url)) {
        return Promise.resolve(new Response("[]", { status: 200, headers: { "content-type": "application/json" } }));
      }
    }
    return raw(input, init);
  };
}
