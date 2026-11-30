// 申込の線を「お客様の申込の書類が届いた時」だけにする（APPLICATION_LINE_DOCS_ONLY・台帳 #882・竹内さんの決定 11/29）のテスト（自己完結ハーネス）
// 実行: npx tsx app/lib/__tests__/application-line-docs-only.test.ts
// 守る試験の2つ（統括役の決め 11/30）:
//   ① 申込の書類（本人確認・収入の書類・記入済みフォーム）が届いた後は DeepSeek に何も渡さない
//   ② 押下だけの会話（申込前のまま）で、書類なしに送られた個人の値は出口の網（alt-pii-gate.altPiiSignal）が拾う
// 値はすべて作り物（実在の人ではない）
import {
  loadPostApplyFacts, resolvePostApply, deepseekSafeCutoff, resolveDeepseekEntrance, badgeMovedBackCore, parallelSecondCutoff,
  toDocsOnlyLine, applicationLineDocsOnlyOn, isAfterCutoff, NO_CUTOFF, type PostApplyFacts,
} from "../post-apply";
import { postApplyAtTurn } from "../line-watch-scope";
import { altPiiSignal, altPiiGateEnabled } from "../alt-pii-gate";
import { isGuarantorContactFilled } from "../guarantor-contact-filled";

let passed = 0, failed = 0; const failures: string[] = []; let current = "";
function describe(name: string, fn: () => void | Promise<void>) { current = name; return fn(); }
async function it(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${current} › ${name}`); }
  catch (e) { failed++; failures.push(`${current} › ${name}`); console.log(`  ✗ ${current} › ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
const eq = (a: unknown, b: unknown, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const T = (d: string) => new Date(d).toISOString();

const FORM = "【申込者様記入欄】\n・氏名 山田花子\n・生年月日 1995年3月12日\n・携帯番号 080-1234-5678";

type Data = { conv: Record<string, unknown>; pushes: string[]; docs: string[]; msgs: Array<{ created_at: string; text: string }>; formError?: boolean };
/** loadPostApplyFacts が読む形だけの作り物の DB（表と or の有無で答えを分ける） */
function fakeSb(d: Data) {
  const desc = (a: { created_at: string }, b: { created_at: string }) => Date.parse(b.created_at) - Date.parse(a.created_at);
  return {
    from(table: string) {
      let usesOr = false;
      const answer = () => {
        if (table === "aix_usage_logs") return { data: d.pushes.map((c) => ({ created_at: c })).sort(desc), error: null };
        if (table === "messages" && usesOr) return d.formError ? { data: null, error: { message: "boom" } } : { data: d.msgs.slice().sort(desc), error: null };
        if (table === "messages") return { data: d.docs.map((c) => ({ created_at: c })).sort(desc), error: null };
        return { data: [], error: null };
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b: any = new Proxy({}, {
        get(_t, k) {
          if (k === "then") return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(answer()).then(res, rej);
          if (k === "maybeSingle") return () => Promise.resolve({ data: d.conv, error: null });
          return () => { if (k === "or") usesOr = true; return b; };
        },
      });
      return b;
    },
  };
}
const load = (d: Data) => loadPostApplyFacts(fakeSb(d) as never, "c-test");
const withEnv = async (v: string | undefined, fn: () => Promise<void> | void) => {
  const prev = process.env.APPLICATION_LINE_DOCS_ONLY;
  if (v === undefined) delete process.env.APPLICATION_LINE_DOCS_ONLY; else process.env.APPLICATION_LINE_DOCS_ONLY = v;
  try { await fn(); } finally { if (prev === undefined) delete process.env.APPLICATION_LINE_DOCS_ONLY; else process.env.APPLICATION_LINE_DOCS_ONLY = prev; }
};

const PUSH = T("2026-11-01T10:00:00Z"), DOC = T("2026-11-02T10:00:00Z"), FORM_AT = T("2026-11-02T09:00:00Z"), BACK = T("2026-11-05T10:00:00Z");
const conv = (o: Record<string, unknown> = {}) => ({ status: "proposing", is_post_apply: false, status_manual_back_at: null, deepseek_cutoff_at: null, ...o });

async function main() {
  process.env.REAPPLY_PARALLEL_2ND = "off"; // 2番手の読みは別の試験（ここでは読まない）

  await describe("スイッチ", async () => {
    await it("既定 off・=on で on", async () => {
      await withEnv(undefined, () => eq(applicationLineDocsOnlyOn(), false));
      await withEnv("on", () => eq(applicationLineDocsOnlyOn(), true));
    });
  });

  await describe("off は今まで通り（押下だけでも申込以降）", async () => {
    await it("押下だけ: 申込以降・DeepSeek に渡さない", async () => {
      await withEnv(undefined, async () => {
        const f = await load({ conv: conv(), pushes: [PUSH], docs: [], msgs: [] });
        eq(f.applicationPushAt, PUSH); eq(f.applicationLineDocsOnly, undefined);
        eq(resolvePostApply(f), { postApply: true, reason: "application_push", movedBack: false });
        eq(deepseekSafeCutoff(f), null);
      });
    });
  });

  await describe("on: 押下だけは申込前（竹内さんの決定）", async () => {
    await it("押下だけ: 申込前・押した時刻は別の欄に残る・線は全部（記録なし）", async () => {
      await withEnv("on", async () => {
        const f = await load({ conv: conv(), pushes: [PUSH], docs: [], msgs: [{ created_at: T("2026-11-01T11:00:00Z"), text: "内覧いつ行けますか" }] });
        eq(f.applicationPushAt, null); eq(f.applicationPushOnlyAt, PUSH); eq(f.applicationLineDocsOnly, true);
        eq(resolvePostApply(f).postApply, false);
        eq(deepseekSafeCutoff(f), NO_CUTOFF);
      });
    });
    await it("フォームの記録が読めない時は直さない（今まで通り押下も線＝渡さない）", async () => {
      await withEnv("on", async () => {
        const f = await load({ conv: conv(), pushes: [PUSH], docs: [], msgs: [], formError: true });
        eq(f.applicationPushAt, PUSH); eq(f.applicationLineDocsOnly, undefined);
        eq(resolvePostApply(f).postApply, true);
        eq(deepseekSafeCutoff(f), null);
      });
    });
  });

  // ═══ 守る試験① 書類が届いた後は DeepSeek に何も渡さない ═══
  await describe("守る試験①: 書類が届いた後は渡さない", async () => {
    await it("押下→本人確認書類: 申込以降・線なし・入口も渡さない", async () => {
      await withEnv("on", async () => {
        const f = await load({ conv: conv(), pushes: [PUSH], docs: [DOC], msgs: [] });
        eq(resolvePostApply(f), { postApply: true, reason: "id_document", movedBack: false });
        eq(deepseekSafeCutoff(f), null); eq(deepseekSafeCutoff(f, { reapply: true }), null);
        const ent = resolveDeepseekEntrance(f); eq(ent.cutoff, null); eq(ent.altPostApply, true);
      });
    });
    await it("押下→記入済みフォーム（書類の画像なし）: 申込以降（理由 application_form）・渡さない", async () => {
      await withEnv("on", async () => {
        const f = await load({ conv: conv(), pushes: [PUSH], docs: [], msgs: [{ created_at: FORM_AT, text: FORM }] });
        eq(f.applicationFormAt, FORM_AT);
        eq(resolvePostApply(f), { postApply: true, reason: "application_form", movedBack: false });
        eq(deepseekSafeCutoff(f), null); eq(resolveDeepseekEntrance(f).cutoff, null);
      });
    });
    await it("押下なしでフォームだけ届いた: 申込以降・渡さない", async () => {
      await withEnv("on", async () => {
        const f = await load({ conv: conv(), pushes: [], docs: [], msgs: [{ created_at: FORM_AT, text: FORM }] });
        eq(resolvePostApply(f).postApply, true); eq(deepseekSafeCutoff(f), null);
      });
    });
    await it("書類の後に戻した: 戻した時刻より後だけ（書類・フォームの時刻は線より前＝渡らない）", async () => {
      await withEnv("on", async () => {
        const f = await load({ conv: conv({ status_manual_back_at: BACK, deepseek_cutoff_at: BACK }), pushes: [PUSH], docs: [DOC], msgs: [{ created_at: FORM_AT, text: FORM }] });
        eq(resolvePostApply(f).movedBack, true);
        const c = deepseekSafeCutoff(f); eq(c, BACK);
        eq(isAfterCutoff(DOC, c), false); eq(isAfterCutoff(FORM_AT, c), false); eq(isAfterCutoff(T("2026-11-06T00:00:00Z"), c), true);
      });
    });
    await it("戻した後にまたフォームが届いた: また申込以降・渡さない", async () => {
      await withEnv("on", async () => {
        const f = await load({ conv: conv({ status_manual_back_at: BACK, deepseek_cutoff_at: BACK }), pushes: [PUSH], docs: [DOC], msgs: [{ created_at: T("2026-11-07T00:00:00Z"), text: FORM }] });
        eq(resolvePostApply(f).postApply, true); eq(deepseekSafeCutoff(f), null); eq(deepseekSafeCutoff(f, { reapply: true }), null);
      });
    });
    await it("印だけ残って戻した後にフォーム: 戻したことにしない（下書きの判定も申込以降）", () => {
      const f: PostApplyFacts = toDocsOnlyLine({ status: "proposing", isPostApply: true, applicationPushAt: PUSH, statusManualBackAt: BACK, applicationFormAt: T("2026-11-07T00:00:00Z") }, true);
      eq(badgeMovedBackCore(f), false);
      eq(deepseekSafeCutoff(f, { reapply: true }), null);
    });
    await it("2番手の線は押下も入れる（遅い方＝安全側）", () => {
      const f = toDocsOnlyLine({ status: "applying", applicationPushAt: T("2026-11-03T00:00:00Z"), idDocumentAt: DOC }, true);
      eq(parallelSecondCutoff(f), T("2026-11-03T00:00:00Z"));
    });
  });

  // ═══ 守る試験② 押下だけの会話で、書類なしに送られた個人の値は出口の網が拾う ═══
  await describe("守る試験②: 押下だけの会話の個人の値は出口の網が拾う", async () => {
    await it("出口の網は既定で動いている", () => eq(altPiiGateEnabled({}), true));
    await it("押下だけ（申込前）で線は全部でも、本文の値は網に当たる", async () => {
      await withEnv("on", async () => {
        const msgs = [
          { created_at: T("2026-11-01T11:00:00Z"), text: "生年月日：1990年1月1日です" },
          { created_at: T("2026-11-01T11:05:00Z"), text: "連絡先は090-1234-5678です" },
          { created_at: T("2026-11-01T11:06:00Z"), text: "メールは taro.example@example.com です" },
        ];
        const f = await load({ conv: conv(), pushes: [PUSH], docs: [], msgs });
        eq(resolvePostApply(f).postApply, false); eq(deepseekSafeCutoff(f), NO_CUTOFF);
        for (const m of msgs) if (!altPiiSignal(m.text)) throw new Error(`網に当たらない: ${m.text}`);
      });
    });
    await it("書類を伴わない記入済みの値（フォームの形）は網に当たり、線でも申込以降になる", async () => {
      eq(!!altPiiSignal(FORM), true);
      await withEnv("on", async () => {
        const f = await load({ conv: conv(), pushes: [PUSH], docs: [], msgs: [{ created_at: FORM_AT, text: FORM }] });
        eq(deepseekSafeCutoff(f), null);
      });
    });
    await it("値の無いふつうの文は網に当たらない（止めすぎない）", () => eq(altPiiSignal("内覧は土曜の午後でお願いします"), null));
  });

  // ═══ 緊急連絡先・連帯保証人の値（統括役の決め 11/30・9b9b81ba の形・値は作り物）═══
  await describe("緊急連絡先・連帯保証人の欄＋値も申込の記録", async () => {
    const GC = "緊急連絡先\n山田太郎　ヤマダタロウ\n大阪府大阪市北区テスト町1-2-3\n090-0000-1111\n父親";
    await it("判定: 欄＋番号・欄＋続柄・欄＋名前は当たる", () => {
      eq(isGuarantorContactFilled(GC), true);
      eq(isGuarantorContactFilled("連帯保証人\n続柄：母\n勤務先 テスト株式会社"), true);
      eq(isGuarantorContactFilled("緊急連絡先\nお名前 山田花子\n大阪府"), true);
      eq(isGuarantorContactFilled("まだ審査出してなかったら緊急連絡先09000001111にして欲しいです"), true);
    });
    await it("判定: 問い・欄の名前だけ・空の型紙は当たらない", () => {
      eq(isGuarantorContactFilled("緊急連絡先って要りますか？"), false);
      eq(isGuarantorContactFilled("友人の緊急連絡先でも行けますか？"), false);
      eq(isGuarantorContactFilled("緊急連絡先は父でも大丈夫ですか\n母は遠方です"), false);
      eq(isGuarantorContactFilled("連帯保証人欄は空白のままで大丈夫ですか？"), false);
      eq(isGuarantorContactFilled("【緊急連絡先】\n・お名前・続柄\n・電話番号"), false);
      eq(isGuarantorContactFilled("保証人代行\n緊急連絡先代行は\n使えませんか？"), false);
    });
    await it("on: 戻した後に緊急連絡先の値が届いた＝また申込以降・渡さない（9b9b81ba の形）", async () => {
      await withEnv("on", async () => {
        const f = await load({ conv: conv({ status_manual_back_at: BACK, deepseek_cutoff_at: BACK }), pushes: [PUSH, T("2026-11-07T00:00:00Z")], docs: [DOC], msgs: [{ created_at: T("2026-11-07T01:00:00Z"), text: GC }] });
        eq(f.applicationFormAt, T("2026-11-07T01:00:00Z"));
        eq(resolvePostApply(f).postApply, true); eq(deepseekSafeCutoff(f), null); eq(deepseekSafeCutoff(f, { reapply: true }), null);
      });
    });
    await it("off: 今まで通り（緊急連絡先の値は線に使わない）", async () => {
      await withEnv(undefined, async () => {
        const f = await load({ conv: conv(), pushes: [], docs: [], msgs: [{ created_at: FORM_AT, text: GC }] });
        eq(f.applicationFormAt, null); eq(resolvePostApply(f).postApply, false);
      });
    });
  });

  await describe("見張りの線（line-watch-scope.postApplyAtTurn）も同じ線", async () => {
    const base = { applicationPushes: [PUSH], idDocuments: [] as string[] };
    await it("off（docsOnly なし）: 押下の後は申込以降", () => eq(postApplyAtTurn("proposing", base, T("2026-11-01T12:00:00Z")).postApply, true));
    await it("on: 押下だけは申込前・フォームの後は申込以降", () => {
      const tl = { ...base, docsOnly: true, applicationForms: [FORM_AT] };
      eq(postApplyAtTurn("proposing", tl, T("2026-11-01T12:00:00Z")).postApply, false);
      eq(postApplyAtTurn("proposing", tl, T("2026-11-02T12:00:00Z")), { postApply: true, reason: "application_form" });
    });
    await it("on でもフォームが読めていない（配列なし）時は今まで通り", () => eq(postApplyAtTurn("proposing", { ...base, docsOnly: true }, T("2026-11-01T12:00:00Z")).postApply, true));
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) { console.log(failures.map((f) => `- ${f}`).join("\n")); process.exit(1); }
}
main();
