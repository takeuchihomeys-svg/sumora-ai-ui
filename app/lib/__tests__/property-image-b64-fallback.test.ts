// app/lib/__tests__/property-image-b64-fallback.test.ts
// 実行: npx tsx app/lib/__tests__/property-image-b64-fallback.test.ts（自己完結ハーネス。全 PASS で exit 0）
//
// 2026-12-10 作業員F（統括役の頼み）: DeepSeek が 400「Failed to download image」を返した時だけ base64 で1回やり直す（IMAGE_READ_B64_FALLBACK・既定 off）
// 400 の本文は案3の読み直しで実際に返ってきた物（request_id は伏せた）。
import { isImageFetch400, readPropertyImage, imageDataUrl } from "../property-image-read";

let passed = 0, failed = 0; const failures: string[] = [];
async function it(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq(a: unknown, b: unknown) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`); }

const DL400 = JSON.stringify({ error: { message: ".messages[0].content[1]: Failed to download image from https://x.supabase.co/storage/v1/object/public/property-images/a.jpg (request_id: x)", type: "invalid_request_error", param: null, code: "invalid_request_error" } });
const UNSUP400 = JSON.stringify({ error: { message: ".messages[0].content[1]: You have uploaded an unsupported image. Please make sure your image is valid and in a supported image format. (request_id: x)", type: "invalid_request_error" } });
const OTHER400 = JSON.stringify({ error: { message: "max_tokens is too large", type: "invalid_request_error" } });
const OK = JSON.stringify({ choices: [{ message: { content: '{"items":[{"property_name":"テストハイツ","room_number":"101","deposit":0,"key_money":0}],"is_property":true}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });

type Call = { url: string; imageUrl?: string };
function mockFetch(seq: Array<(c: Call) => Response>, calls: Call[]) {
  let i = 0;
  globalThis.fetch = (async (input: unknown, init?: { body?: string }) => {
    const url = String(input);
    let imageUrl: string | undefined;
    if (init?.body) { try { imageUrl = JSON.parse(init.body).messages[0].content[1].image_url.url; } catch { /* 画像の取得 */ } }
    const c = { url, imageUrl }; calls.push(c);
    const f = seq[i++]; if (!f) throw new Error("呼ばれ過ぎ");
    return f(c);
  }) as typeof fetch;
}
const img = () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), { status: 200, headers: { "content-type": "image/jpeg" } });
const env = process.env as Record<string, string | undefined>;
env.DEEPSEEK_API_KEY = "test-key";
env.IMAGE_READ_ERROR_BODY = "off";
const realFetch = globalThis.fetch;

(async () => {
  await it("取りに行けない 400・形が合わない 400 だけを拾う（他の 400・429・500 は拾わない）", () => {
    eq(isImageFetch400(400, DL400), true);
    eq(isImageFetch400(400, UNSUP400), true);
    eq(isImageFetch400(400, OTHER400), false);
    eq(isImageFetch400(429, DL400), false);
    eq(isImageFetch400(500, DL400), false);
  });

  await it("off（既定）: 400 でもやり直さない（呼び出しは1回）", async () => {
    delete env.IMAGE_READ_B64_FALLBACK;
    const calls: Call[] = [];
    mockFetch([() => new Response(DL400, { status: 400 })], calls);
    const r = await readPropertyImage("https://x/property-images/a.jpg");
    eq(calls.length, 1); eq(r.items.length, 0); eq(r.raw, "HTTP 400");
  });

  await it("on: 取りに行けない 400 → 画像を自分で取り data URL で1回やり直す", async () => {
    env.IMAGE_READ_B64_FALLBACK = "on";
    const calls: Call[] = [];
    mockFetch([() => new Response(DL400, { status: 400 }), img, () => new Response(OK, { status: 200 })], calls);
    const r = await readPropertyImage("https://x/property-images/a.jpg");
    eq(calls.length, 3);
    eq(calls[0].imageUrl, "https://x/property-images/a.jpg");
    eq(calls[1].url, "https://x/property-images/a.jpg");
    eq(String(calls[2].imageUrl).startsWith("data:image/jpeg;base64,"), true);
    eq(r.items.length, 1); eq(r.items[0].deposit, 0);
  });

  await it("on: 成功する物は URL のまま（やり直さない）", async () => {
    const calls: Call[] = [];
    mockFetch([() => new Response(OK, { status: 200 })], calls);
    const r = await readPropertyImage("https://x/property-images/a.jpg");
    eq(calls.length, 1); eq(r.items.length, 1);
  });

  await it("on: 他の 400 はやり直さない", async () => {
    const calls: Call[] = [];
    mockFetch([() => new Response(OTHER400, { status: 400 })], calls);
    await readPropertyImage("https://x/property-images/a.jpg");
    eq(calls.length, 1);
  });

  await it("on: やり直しも 400 なら2回目で止める（3回目は無い）", async () => {
    const calls: Call[] = [];
    mockFetch([() => new Response(DL400, { status: 400 }), img, () => new Response(UNSUP400, { status: 400 })], calls);
    const r = await readPropertyImage("https://x/property-images/a.jpg");
    eq(calls.length, 3); eq(r.items.length, 0);
  });

  await it("on: 自分でも取れない時は1回目の結果を返す", async () => {
    const calls: Call[] = [];
    mockFetch([() => new Response(DL400, { status: 400 }), () => new Response("no", { status: 404 })], calls);
    const r = await readPropertyImage("https://x/property-images/a.jpg");
    eq(calls.length, 2); eq(r.raw, "HTTP 400");
  });

  await it("data URL にしない: 画像でない・空", async () => {
    const calls: Call[] = [];
    mockFetch([() => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }), () => new Response(new Uint8Array([]), { status: 200, headers: { "content-type": "image/png" } })], calls);
    eq(await imageDataUrl("https://x/a"), null);
    eq(await imageDataUrl("https://x/b"), null);
  });

  globalThis.fetch = realFetch;
  console.log(`\n${failed === 0 ? "✅ 全 PASS" : "❌ 失敗あり"}  ${passed} passed / ${failed} failed`);
  if (failed) { failures.forEach((f) => console.log(`  - ${f}`)); process.exit(1); }
})();
