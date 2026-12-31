// 2026-12-24 作業員W1（統括役の頼み・個人情報を DeepSeek に渡さない決まり 414dc9d4 の線）: 年つきの生年月日が DeepSeek に渡る穴を出口で塞ぐ
//   ① pii-mask.maskBirthdates（純関数）② llm-request-sanitize の fetch の包みで Anthropic・OpenAI 以外の宛先だけに当てる（ALT_BIRTHDATE_MASK=off で止める）
//   ③ 直の口 callDeepSeek も包みを通る ④ 入口の統括の比べ（conductor_intake の5番に1番）は伏せた写しを渡す（CONDUCTOR_INTAKE_DS_MASK=off で止める）
//   ⑤ 道ごとの点検（scripts/audit-alt-birthdate.ts）が直しの後に 0 になる。値は全部作り物
// 実行: npx tsx app/lib/__tests__/alt-birthdate-mask.test.ts（自己完結ハーネス。全 PASS で exit 0）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { maskBirthdates, mightHaveBirthdate, BIRTHDATE_TOKEN, maskPII, buildAltNameMask } from "../pii-mask";
import { redactBirthdatesInJsonBody, wrapFetchWithLlmSanitizer, altBirthdateMaskOn } from "../llm-request-sanitize";
import { intakeDsUser } from "../conductor-intake-server";
import { callDeepSeek } from "../vision-alt-provider";
import { runWithSwitchStage, type SwitchStageCtx } from "../switch-stage";
import { runMatrix, BIRTH_INPUTS, YEAR_MONTH_LEFT } from "../../../scripts/audit-alt-birthdate";

let passed = 0, failed = 0; const failures: string[] = [];
async function it(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function ok(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
function eq<T>(a: T, b: T, msg = "") { if (a !== b) throw new Error(`${msg} expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); }

const MUST_MASK = [
  ...BIRTH_INPUTS.map((x) => x.text),
  "1996年5月中生まれ", "生年月日は1996年5月中です", "1996年5月中", "平成8年5月中", "誕生日は1996年5月中です",
  "19960514生まれ", "H8.5.14生まれ", "生年月日（西暦）：1996/05/14", "１９９６／５／１４", "契約者 1996年5月14日", "入居者 1996年5月14日",
  "昭和60年5月14日", "1996-05-14生",
];
const MUST_KEEP = [
  "2026年12月14日に内覧", "1998年3月築", "築年月 1998年3月", "建築年月日 1998年3月10日", "1998/03/10 竣工", "入居 2027年1月20日",
  "2026/12/14", "平成20年3月築", "1996年", "令和8年12月14日に入居", "12月14日に内覧", "家賃 8.5万円", "2009年3月10日築",
  "築27年（1998年3月）", "2005年3月10日にリフォーム", "https://example.jp/2005/03/10/a", "1950円", "管理費 5000円 1/2/3",
  "平成10年3月10日竣工", "2026年1月14日生活保護の相談", "生年月日：[回答済み・非表示]", "お誕生日おめでとうございます",
];
const ROUND_TEXT = /(?:19[2-9]\d|200\d)\s*年\s*\d{1,2}\s*月|平成\s*\d{1,2}\s*年\s*\d{1,2}\s*月|(?:19[2-9]\d|200\d)\s*[/.\-]\s*\d{1,2}|[１][９][０-９]{2}\s*[年／]/;

async function main() {
  await it("① 生年月日の形（見出しの前後・見出し無しの古い年・和暦・斜線・点・全角・丸めた「月中」・8桁）は全部伏せる", () => {
    for (const t of MUST_MASK) {
      const m = maskBirthdates(t);
      ok(m.includes(BIRTHDATE_TOKEN), `伏せていない: ${t} → ${m}`);
      ok(!YEAR_MONTH_LEFT.test(m) && !ROUND_TEXT.test(m), `年月が残る: ${t} → ${m}`);
    }
  });
  await it("① 見出しの語は残す（「生年月日は」「誕生日は」「生まれ」）・年の無い誕生日も見出しがあれば伏せる", () => {
    eq(maskBirthdates("生年月日は1996/5/14です"), `生年月日は${BIRTHDATE_TOKEN}です`);
    eq(maskBirthdates("1996年5月14日生まれです"), `${BIRTHDATE_TOKEN}生まれです`);
    eq(maskBirthdates("誕生日は5月14日"), `誕生日は${BIRTHDATE_TOKEN}`);
    eq(maskBirthdates("2021年5月14日生まれの子"), `${BIRTHDATE_TOKEN}生まれの子`);
  });
  await it("① 生年月日でない日付（今の日付・築年月・竣工・リフォーム・入居・URL・金額）は1字も変えない", () => {
    for (const t of MUST_KEEP) eq(maskBirthdates(t), t, `変えた: ${t}`);
  });
  await it("① 生年月日らしい物の無い文は速い判定で素通し（同じ文字列）", () => {
    const t = "内覧は12月20日の14時でお願いします。家賃は8万円までです";
    eq(mightHaveBirthdate(t), false);
    eq(maskBirthdates(t), t);
  });
  await it("① maskPII が丸めた後（1996年5月中）でも伏せる＝入口で丸める道の取りこぼしも出口で拾う", () => {
    const rounded = maskPII("よろしくお願いします。1996年5月14日です");
    ok(/1996年5月中/.test(rounded), `前提: maskPII は年月を残す: ${rounded}`);
    const m = maskBirthdates(rounded);
    ok(!YEAR_MONTH_LEFT.test(m), m);
  });

  await it("② 本文の JSON: system と user の文の生年月日を伏せ、画像（data: の URL・data の欄）は触らない", () => {
    const img = "data:image/jpeg;base64,AAAA1996/05/14BBBB";
    const body = JSON.stringify({
      model: "deepseek-v4-flash",
      messages: [
        { role: "system", content: "材料: お客様は 生年月日 平成8年5月14日" },
        { role: "user", content: [{ type: "text", text: "1996/5/14が生年月日です" }, { type: "image_url", image_url: { url: img } }, { type: "image", source: { type: "base64", data: "1996/05/14生" } }] },
      ],
    });
    const r = redactBirthdatesInJsonBody(body, {});
    eq(r.hits, 2, "伏せた文の数");
    const j = JSON.parse(r.body);
    ok(!YEAR_MONTH_LEFT.test(j.messages[0].content), j.messages[0].content);
    ok(!YEAR_MONTH_LEFT.test(j.messages[1].content[0].text), j.messages[1].content[0].text);
    eq(j.messages[1].content[1].image_url.url, img, "data: の URL");
    eq(j.messages[1].content[2].source.data, "1996/05/14生", "data の欄");
  });
  await it("② 伏せる物が無い本文は書式ごとそのまま（前置きキャッシュの先頭一致を壊さない）・JSON でない本文もそのまま", () => {
    const body = JSON.stringify({ messages: [{ role: "user", content: "生年月日の書き方を教えてください" }] }, null, 1);
    const r = redactBirthdatesInJsonBody(body, {});
    eq(r.hits, 0); eq(r.body, body);
    eq(redactBirthdatesInJsonBody("1996年5月14日生まれ {", {}).body, "1996年5月14日生まれ {");
  });
  await it("② ALT_BIRTHDATE_MASK=off で止まる（既定は on）", () => {
    const body = JSON.stringify({ messages: [{ role: "user", content: "1996年5月14日生まれです" }] });
    eq(altBirthdateMaskOn({}), true);
    eq(altBirthdateMaskOn({ ALT_BIRTHDATE_MASK: "off" }), false);
    eq(redactBirthdatesInJsonBody(body, { ALT_BIRTHDATE_MASK: "off" }).body, body);
    eq(redactBirthdatesInJsonBody(body, { ALT_BIRTHDATE_MASK: " OFF " }).body, body);
  });

  await it("② 段の名簿で読む: 表（rollout_overrides）の off で止まる・表に行が無ければ on（統括役が表で下げられる）", async () => {
    const box = (overrides: SwitchStageCtx["overrides"]): SwitchStageCtx => ({ conversationId: "conv-test-0000", overrides, loadedAt: 0, fellBack: false });
    eq(runWithSwitchStage(box([{ switch_name: "ALT_BIRTHDATE_MASK", stage: "off" }]), () => altBirthdateMaskOn({})), false, "表の off");
    eq(runWithSwitchStage(box([]), () => altBirthdateMaskOn({})), true, "表に行が無い");
    const raw = "架空 太郎様 090-1234-5678";
    eq(await runWithSwitchStage(box([{ switch_name: "CONDUCTOR_INTAKE_DS_MASK", stage: "off" }]), () => intakeDsUser(raw, "conv-test-0000", {}, async () => buildAltNameMask(["架空 太郎"], []))), raw, "比べの伏せも表の off で素の文");
  });

  const send = async (url: string): Promise<string> => {
    let captured = "";
    const stub = (async (_i: RequestInfo | URL, init?: RequestInit) => { captured = String(init?.body ?? ""); return new Response("{}"); }) as typeof fetch;
    await wrapFetchWithLlmSanitizer(stub)(url, { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "生年月日は1996/5/14です" }] }) });
    return captured;
  };
  await it("② fetch の包み: DeepSeek・Qwen に出る本文は伏せる／Claude・OpenAI（渡してよい）は今まで通り", async () => {
    ok(!YEAR_MONTH_LEFT.test(await send("https://api.deepseek.com/v1/chat/completions")), "DeepSeek");
    ok(!YEAR_MONTH_LEFT.test(await send("https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions")), "Qwen");
    ok(YEAR_MONTH_LEFT.test(await send("https://api.anthropic.com/v1/messages")), "Claude は変えない");
    ok(YEAR_MONTH_LEFT.test(await send("https://api.openai.com/v1/chat/completions")), "OpenAI は変えない");
  });

  await it("③ 直の口 callDeepSeek（網を通らない道）も、包みの後は年月が DeepSeek に届かない", async () => {
    const g = globalThis as unknown as { fetch: typeof fetch };
    const realFetch = g.fetch;
    const prevKey = process.env.DEEPSEEK_API_KEY;
    let captured = "";
    g.fetch = wrapFetchWithLlmSanitizer((async (_i: RequestInfo | URL, init?: RequestInit) => {
      captured = String(init?.body ?? "");
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }], usage: {} }), { status: 200 });
    }) as typeof fetch) as unknown as typeof fetch;
    process.env.DEEPSEEK_API_KEY = "test-key-not-real";
    try {
      const r = await callDeepSeek("材料: 誕生日は1996年5月14日", "よろしくお願いします。１９９６年５月１４日です", { record: false, thinking: false });
      eq(r?.text, "ok");
      ok(captured.length > 0, "送った");
      const j = JSON.parse(captured) as { messages: Array<{ content: string }> };
      for (const m of j.messages) ok(!YEAR_MONTH_LEFT.test(m.content), m.content);
    } finally {
      g.fetch = realFetch;
      if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = prevKey;
    }
  });

  const MASK = buildAltNameMask(["架空 太郎"], ["架空"]);
  const USER = "お客様の今の番: 架空です。12月20日の内覧でお願いします\nスタッフの直前: 架空 太郎様 ご連絡ありがとうございます 090-1234-5678";
  await it("④ 入口の統括の比べ: 名前・電話は伏せ、日付は残す（比べに要る）", async () => {
    const u = await intakeDsUser(USER, "conv-test-0000", {}, async () => MASK);
    ok(u !== null, "null");
    ok(!/架空/.test(u as string), `名前が残る: ${u}`);
    ok(!/090-1234-5678/.test(u as string), `電話が残る: ${u}`);
    ok(/12月20日/.test(u as string), `日付を丸めた: ${u}`);
  });
  await it("④ 名前が読めない時は null（比べない）・CONDUCTOR_INTAKE_DS_MASK=off は今までの素の文", async () => {
    eq(await intakeDsUser(USER, "conv-test-0000", {}, async () => { throw new Error("db"); }), null);
    eq(await intakeDsUser(USER, "conv-test-0000", { CONDUCTOR_INTAKE_DS_MASK: "off" }, async () => MASK), USER);
  });
  await it("④ 配線: 比べの DeepSeek には伏せた写し（dsUser）を渡し、素の user は渡さない（Sonnet は今まで通り user）", () => {
    const src = readFileSync(join(__dirname, "..", "conductor-intake-server.ts"), "utf8");
    ok(/const dsUser = await intakeDsUser\(user, o\.conversationId\)/.test(src), "intakeDsUser を呼ぶ");
    ok(/callDeepSeek\(prefix, dsUser,/.test(src), "callDeepSeek に dsUser");
    ok(!/callDeepSeek\(prefix, user,/.test(src), "callDeepSeek に素の user が残る");
    ok(/messages: \[\{ role: "user", content: user \}\]/.test(src), "Sonnet は user のまま");
  });

  await it("⑤ 道ごとの点検: 今（止めた時）は年月が渡る道がある／直しの後は全部の道で0", async () => {
    const before = await runMatrix(false);
    const after = await runMatrix(true);
    ok(before.some((r) => r.leak), "今の穴を再現できていない");
    const left = after.filter((r) => r.leak);
    eq(left.length, 0, `直しの後に渡る: ${left.map((r) => `${r.chain}/${r.input}`).join(",")}`);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) { for (const f of failures) console.log(`  - ${f}`); process.exit(1); }
}
main();
