// 物件の資料の画像の読みの宛先（IMAGE_READ_PROVIDER=openai・台本だけ）のテスト（自己完結ハーネス）
// 2026-12-10 作業員F（統括役 (d)）。実行: npx tsx app/lib/__tests__/image-read-openai.test.ts
import { imageReadProvider, imageReadRequest, openaiUsageAsDeepSeek, IMAGE_READ_OPENAI_ENDPOINT, PROPERTY_IMAGE_ENDPOINT, propertyImagePrompt } from "../property-image-read";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(name); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); }

const URL1 = "https://example.supabase.co/storage/v1/object/public/property-images/a.jpg";
const DS = { DEEPSEEK_API_KEY: "ds" };

it("既定は DeepSeek・要求の形は今まで（推論なし＝thinking disabled・温度0・max_tokens）と同じ", () => {
  const r = imageReadRequest(URL1, { thinking: false, maxTokens: 3000 }, DS)!;
  eq(r.provider, "deepseek"); eq(r.endpoint, PROPERTY_IMAGE_ENDPOINT); eq(r.model, "deepseek-flash");
  eq(r.body, { model: "deepseek-flash", max_tokens: 3000, thinking: { type: "disabled" }, temperature: 0,
    messages: [{ role: "user", content: [{ type: "text", text: propertyImagePrompt(DS) }, { type: "image_url", image_url: { url: URL1 } }] }] });
});
it("推論ありの DeepSeek は thinking・温度を送らない（今まで通り）", () => {
  const r = imageReadRequest(URL1, { thinking: true, maxTokens: 8000 }, DS)!;
  eq("thinking" in r.body, false); eq("temperature" in r.body, false); eq(r.body.max_tokens, 8000);
});
it("IMAGE_READ_PROVIDER=openai で OpenAI（使い方の表 light: max_completion_tokens・温度なし・思考 low・キャッシュの鍵）", () => {
  const env = { ...DS, IMAGE_READ_PROVIDER: "openai", OPENAI_API_KEY: "oa" };
  const r = imageReadRequest(URL1, { thinking: false, maxTokens: 3000 }, env)!;
  eq(r.provider, "openai"); eq(r.endpoint, IMAGE_READ_OPENAI_ENDPOINT); eq(r.model, "gpt-6.1-terra"); eq(r.apiKey, "oa");
  eq(r.body.max_completion_tokens, 8192); eq("max_tokens" in r.body, false); eq("temperature" in r.body, false); eq("thinking" in r.body, false);
  eq(r.body.reasoning_effort, "low"); eq(r.body.prompt_cache_key, "sumora-property_image_read");
});
it("本番（VERCEL あり）では env に openai があっても DeepSeek のまま（台本だけの道）", () => {
  eq(imageReadProvider({ IMAGE_READ_PROVIDER: "openai", VERCEL: "1" }), "deepseek");
  eq(imageReadRequest(URL1, { thinking: false, maxTokens: 3000 }, { ...DS, IMAGE_READ_PROVIDER: "openai", OPENAI_API_KEY: "oa", VERCEL: "1" })!.provider, "deepseek");
});
it("OpenAI の鍵が無い時は送らない（黙って DeepSeek に倒さない）", () => {
  eq(imageReadRequest(URL1, { thinking: false, maxTokens: 3000 }, { ...DS, IMAGE_READ_PROVIDER: "openai" }), null);
});
it("OpenAI には base64 の画像を送らない（出所が分からない）", () => {
  eq(imageReadRequest("data:image/jpeg;base64,AAAA", { thinking: false, maxTokens: 3000 }, { IMAGE_READ_PROVIDER: "openai", OPENAI_API_KEY: "oa" }), null);
});
it("送る文字は固定の読みの指示だけ（画像の他に会話の文字が入らない）", () => {
  const r = imageReadRequest(URL1, { thinking: false, maxTokens: 3000 }, { IMAGE_READ_PROVIDER: "openai", OPENAI_API_KEY: "oa" })!;
  const msgs = r.body.messages as Array<{ content: Array<{ type: string; text?: string }> }>;
  eq(msgs.length, 1); eq(msgs[0].content.filter((c) => c.type === "text").map((c) => c.text), [propertyImagePrompt({})]);
});
it("モデルは IMAGE_READ_OPENAI_MODEL で替えられる", () => {
  eq(imageReadRequest(URL1, { thinking: false, maxTokens: 3000 }, { IMAGE_READ_PROVIDER: "openai", OPENAI_API_KEY: "oa", IMAGE_READ_OPENAI_MODEL: "gpt-6.2-sol" })!.model, "gpt-6.2-sol");
});
it("OpenAI の usage を DeepSeek の形に（キャッシュの一致）", () => {
  eq(openaiUsageAsDeepSeek({ prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 800 } }),
    { prompt_tokens: 1000, completion_tokens: 50, prompt_cache_hit_tokens: 800, prompt_cache_miss_tokens: 200 });
  eq(openaiUsageAsDeepSeek(undefined), undefined);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) { console.log(failures.join("\n")); process.exit(1); }
