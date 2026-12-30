// 【申込へ】の押下だけで申込中になった会話を、自動の下書きとブレインで申込前として扱う（APPLICATION_LINE_STATUS_NEEDS_DOCS・既定 off・KB 701730c4）のテスト（自己完結ハーネス）
// 実行: npx tsx app/lib/__tests__/application-status-needs-docs.test.ts
// 守る事:
//   ① 当てるのは status の出所が aix_apply・申込中／審査中・お客様の申込の書類がまだ無い（戻しの後に無い）会話だけ。sync_screening・手で変えた status・書類がある会話は今まで通り止める
//   ② 読めない・迷う時は今まで通り止める（事実を入れない）。スイッチ off の時は DB を余計に読まない
//   ③ DeepSeek に渡さない側（resolvePostApply・deepseekPostApply・resolveDeepseekEntrance）は変えない
//   ④ 配線: bg-async の status の止め・ブレインの関所・brain-core の1行・generate-reply の申込以降の切り替え・段の名簿
// 値はすべて作り物（実在の人ではない）。実物の形（押下→内覧の前・書類なし）は伏せて作り直した
import { readFileSync } from "fs";
import { join } from "path";
import {
  loadPostApplyFacts, resolvePostApply, postApplyDraftSkip, deepseekPostApply, resolveDeepseekEntrance,
  statusAixApplyBeforeDocs, preApplyStatusOf, statusBeforeDocsOf, isCustomerApplicationDocMark, applicationStatusNeedsDocsOn,
  statusBeforeDocsForDraft, brainStatusBeforeDocs, STATUS_DOC_MARK_CAP, type PostApplyFacts,
} from "../post-apply";
import { STAGED_SWITCHES } from "../switch-stage";

let passed = 0, failed = 0; const failures: string[] = []; let current = "";
function describe(name: string, fn: () => void | Promise<void>) { current = name; return fn(); }
async function it(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${current} › ${name}`); }
  catch (e) { failed++; failures.push(`${current} › ${name}`); console.log(`  ✗ ${current} › ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
const eq = (a: unknown, b: unknown, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const T = (d: string) => new Date(d).toISOString();

const PUSH = T("2026-12-12T01:45:00Z"), HIST = T("2026-12-12T01:45:02Z"), DOC = T("2026-12-13T03:00:00Z"), BACK = T("2026-12-20T03:00:00Z");
const AIX_SRC = { trigger: "aix_apply", from: "viewing", to: "applying", at: HIST };
/** 押下（書式）で applying になり、書類がまだ無い会話（書類だけの線が効いている・書類の印も読めた） */
const base = (o: Partial<PostApplyFacts> = {}): PostApplyFacts => ({
  status: "applying", isPostApply: false, applicationPushAt: null, applicationPushOnlyAt: PUSH, idDocumentAt: null,
  statusManualBackAt: null, deepseekCutoffAt: null, applicationFormAt: null, applicationFormUnreadable: false, applicationLineDocsOnly: true,
  statusSource: AIX_SRC, customerDocMarkAt: null, customerDocMarkRead: true, ...o,
});

const FORM = "【申込者様記入欄】\n・氏名 山田花子\n・生年月日 1995年3月12日\n・携帯番号 080-1234-5678";

type Data = {
  conv: Record<string, unknown>; pushes: string[]; docs: string[];
  forms?: Array<{ created_at: string; text: string }>;
  hist?: Array<Record<string, unknown>>; histError?: boolean;
  marks?: Array<{ created_at: string; text: string | null; image_type?: string | null }>; marksError?: boolean;
};
/** loadPostApplyFacts が読む形だけの作り物の DB。読んだ表を数える */
function fakeSb(d: Data, seen: string[] = []) {
  const desc = (a: { created_at: string }, b: { created_at: string }) => Date.parse(b.created_at) - Date.parse(a.created_at);
  return {
    from(table: string) {
      seen.push(table);
      let sel = ""; let usesOr = false;
      const answer = () => {
        if (table === "aix_usage_logs") return { data: d.pushes.map((c) => ({ created_at: c })).sort(desc), error: null };
        if (table === "conversation_stage_history") return d.histError ? { data: null, error: { message: "boom" } } : { data: (d.hist ?? []).slice(0, 1), error: null };
        if (table === "messages" && usesOr && sel.includes("image_type")) return d.marksError ? { data: null, error: { message: "boom" } } : { data: (d.marks ?? []).slice().sort(desc).slice(0, STATUS_DOC_MARK_CAP), error: null };
        if (table === "messages" && usesOr) return { data: (d.forms ?? []).slice().sort(desc), error: null };
        if (table === "messages") return { data: d.docs.map((c) => ({ created_at: c })).sort(desc), error: null };
        return { data: [], error: null };
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b: any = new Proxy({}, {
        get(_t, k) {
          if (k === "then") return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(answer()).then(res, rej);
          if (k === "maybeSingle") return () => Promise.resolve({ data: d.conv, error: null });
          return (...args: unknown[]) => { if (k === "or") usesOr = true; if (k === "select") sel = String(args[0] ?? ""); return b; };
        },
      });
      return b;
    },
  };
}
const ENV_KEYS = ["APPLICATION_LINE_DOCS_ONLY", "APPLICATION_LINE_STATUS_NEEDS_DOCS"] as const;
const withEnv = async (v: Partial<Record<(typeof ENV_KEYS)[number], string>>, fn: () => Promise<void> | void) => {
  const prev = ENV_KEYS.map((k) => process.env[k]);
  for (const k of ENV_KEYS) { if (v[k] === undefined) delete process.env[k]; else process.env[k] = v[k]; }
  try { await fn(); } finally { ENV_KEYS.forEach((k, i) => { if (prev[i] === undefined) delete process.env[k]; else process.env[k] = prev[i]; }); }
};
const ON = { APPLICATION_LINE_DOCS_ONLY: "on", APPLICATION_LINE_STATUS_NEEDS_DOCS: "on" };
const conv = (o: Record<string, unknown> = {}) => ({ status: "applying", is_post_apply: false, status_manual_back_at: null, deepseek_cutoff_at: null, ...o });
const histRow = (o: Record<string, unknown> = {}) => ({ from_status: "viewing", to_status: "applying", trigger: "aix_apply", changed_at: HIST, ...o });

async function main() {
  process.env.REAPPLY_PARALLEL_2ND = "off"; // 2番手の読みは別の試験（ここでは読まない）

  await describe("スイッチ", async () => {
    await it("既定 off・=on で on・名簿に既定 off で載っている", async () => {
      eq(applicationStatusNeedsDocsOn({}), false);
      eq(applicationStatusNeedsDocsOn({ APPLICATION_LINE_STATUS_NEEDS_DOCS: "on" }), true);
      const row = STAGED_SWITCHES.find((s) => s.name === "APPLICATION_LINE_STATUS_NEEDS_DOCS");
      eq(!!row, true, "名簿"); eq(row?.defaultStage, { kind: "off" }, "既定");
    });
  });

  await describe("判定（純関数）", async () => {
    await it("押下で applying・書類なし: 申込前として扱う（押下の前の status）", () => {
      eq(statusAixApplyBeforeDocs(base()), true);
      eq(statusBeforeDocsOf(base()), "viewing");
    });
    await it("押下で screening になった形も同じ（行き先が今の status）", () => {
      eq(statusAixApplyBeforeDocs(base({ status: "screening", statusSource: { ...AIX_SRC, to: "screening" } })), true);
    });
    await it("screening の同期・手で変えた status・出所の記録なしは今まで通り", () => {
      eq(statusAixApplyBeforeDocs(base({ statusSource: { ...AIX_SRC, trigger: "sync_screening" } })), false, "sync");
      eq(statusAixApplyBeforeDocs(base({ statusSource: { ...AIX_SRC, trigger: "manual" } })), false, "manual");
      eq(statusAixApplyBeforeDocs(base({ statusSource: null })), false, "記録なし");
      eq(statusAixApplyBeforeDocs(base({ statusSource: undefined })), false, "読んでいない（スイッチ off）");
    });
    await it("押下の行の後に記録なしで status が変わった（行き先と今の status が違う）は今まで通り", () => {
      eq(statusAixApplyBeforeDocs(base({ status: "screening" })), false);
    });
    await it("申込中／審査中でない status には当てない", () => {
      eq(statusAixApplyBeforeDocs(base({ status: "contract", statusSource: { ...AIX_SRC, to: "contract" } })), false);
      eq(statusAixApplyBeforeDocs(base({ status: "proposing", statusSource: { ...AIX_SRC, to: "proposing" } })), false);
    });
    await it("書類だけの線が効いていない・書類の印が読めない時は今まで通り", () => {
      eq(statusAixApplyBeforeDocs(base({ applicationLineDocsOnly: false, applicationPushAt: PUSH })), false, "線");
      // フォームの記録が読めず書類だけの線に直していない時は、押下の記録が見つからなくても今まで通り（押下の読みが抜けた・押下の前の会話）
      eq(statusAixApplyBeforeDocs(base({ applicationLineDocsOnly: false, applicationPushOnlyAt: null })), false, "線（押下の記録なし）");
      eq(statusAixApplyBeforeDocs(base({ applicationLineDocsOnly: undefined, applicationPushOnlyAt: null })), false, "線（読んでいない）");
      eq(statusAixApplyBeforeDocs(base({ customerDocMarkRead: false })), false, "読めない");
      eq(statusAixApplyBeforeDocs(base({ customerDocMarkRead: undefined })), false, "読んでいない");
    });
    await it("本人確認／収入の書類・記入済みフォーム・印がある会話は今まで通り（申込以降）", () => {
      eq(statusAixApplyBeforeDocs(base({ idDocumentAt: DOC })), false, "書類");
      eq(statusAixApplyBeforeDocs(base({ applicationFormAt: DOC })), false, "フォーム");
      eq(statusAixApplyBeforeDocs(base({ isPostApply: true })), false, "印");
    });
    await it("書類の印の通: 戻しが無ければ今まで通り・戻しより前なら申込前・同時刻と後は申込以降", () => {
      eq(statusAixApplyBeforeDocs(base({ customerDocMarkAt: DOC })), false, "戻しなし");
      eq(statusAixApplyBeforeDocs(base({ customerDocMarkAt: DOC, deepseekCutoffAt: BACK })), true, "前");
      eq(statusAixApplyBeforeDocs(base({ customerDocMarkAt: BACK, deepseekCutoffAt: BACK })), false, "同時刻");
      eq(statusAixApplyBeforeDocs(base({ customerDocMarkAt: T("2026-12-21T00:00:00Z"), statusManualBackAt: BACK })), false, "後");
    });
    await it("前の申込（書類）の後に戻し、また押下だけで申込中になった会話は申込前", () => {
      eq(statusAixApplyBeforeDocs(base({ idDocumentAt: DOC, customerDocMarkAt: DOC, deepseekCutoffAt: BACK, statusSource: { ...AIX_SRC, at: T("2026-12-22T00:00:00Z") } })), true);
    });
    await it("押下の前の status: 申込以降・終わり・空は proposing", () => {
      eq(preApplyStatusOf(base({ statusSource: { ...AIX_SRC, from: "viewing_scheduled" } })), "viewing_scheduled");
      for (const from of [null, "", "applying", "screening", "contract", "closed_lost"]) eq(preApplyStatusOf(base({ statusSource: { ...AIX_SRC, from } })), "proposing", String(from));
      eq(statusBeforeDocsOf(base({ statusSource: { ...AIX_SRC, trigger: "sync_screening" } })), null, "当たらない時は null");
    });
  });

  await describe("下書きを止める判定と DeepSeek の線", async () => {
    await it("当たる会話は下書きを止めない・当たらない会話は今まで通り止める", () => {
      eq(postApplyDraftSkip(base(), {}), false, "当たる");
      eq(postApplyDraftSkip(base({ statusSource: { ...AIX_SRC, trigger: "sync_screening" } }), {}), true, "sync");
      eq(postApplyDraftSkip(base({ idDocumentAt: DOC }), {}), true, "書類");
    });
    await it("DeepSeek に渡さない側は変えない（status で申込以降のまま・Claude）", () => {
      eq(resolvePostApply(base()).postApply, true, "resolvePostApply");
      eq(deepseekPostApply(base(), {}), true, "deepseekPostApply");
      eq(resolveDeepseekEntrance(base(), {}).altPostApply, true, "入口");
    });
  });

  await describe("書類の印（1通）", async () => {
    await it("書類の分類・保存の名前・記入済みフォーム・年収・生年月日は印", () => {
      eq(isCustomerApplicationDocMark({ text: "[画像]", image_type: "id_document" }), true, "本人確認の分類");
      eq(isCustomerApplicationDocMark({ text: "[画像]", image_type: "income_document" }), true, "収入の分類");
      eq(isCustomerApplicationDocMark({ text: "[画像] 本人確認書類", image_type: null }), true, "保存の名前");
      eq(isCustomerApplicationDocMark({ text: FORM, image_type: null }), true, "フォーム");
      eq(isCustomerApplicationDocMark({ text: "年収 350万円です", image_type: null }), true, "年収");
      eq(isCustomerApplicationDocMark({ text: "1995年3月12日生まれです", image_type: null }), true, "生年月日");
    });
    await it("電話番号・メールだけ・ふつうの問いは印にしない", () => {
      eq(isCustomerApplicationDocMark({ text: "当日の連絡は 080-1234-5678 までお願いします", image_type: null }), false, "電話");
      eq(isCustomerApplicationDocMark({ text: "資料は taro.example@example.com に送ってください", image_type: null }), false, "メール");
      eq(isCustomerApplicationDocMark({ text: "内覧してから決めたいです。申込に必要な物は何ですか？", image_type: null }), false, "問い");
      eq(isCustomerApplicationDocMark({ text: null, image_type: null }), false, "空");
    });
  });

  await describe("読み（作り物の DB）", async () => {
    const d = (o: Partial<Data> = {}): Data => ({ conv: conv(), pushes: [PUSH], docs: [], forms: [], hist: [histRow()], marks: [{ created_at: T("2026-12-12T02:00:00Z"), text: "[画像]", image_type: "property" }], ...o });
    await it("on: 押下だけの申込中は出所と書類の印を読み、押下の前の status になる", async () => withEnv(ON, async () => {
      const f = await loadPostApplyFacts(fakeSb(d()) as never, "c-test");
      eq(f.statusSource, AIX_SRC, "出所"); eq(f.customerDocMarkRead, true, "読めた"); eq(statusBeforeDocsOf(f), "viewing");
    }));
    await it("off（既定）: 出所も書類の印も読まない＝今まで通り", async () => withEnv({ APPLICATION_LINE_DOCS_ONLY: "on" }, async () => {
      const seen: string[] = [];
      const f = await loadPostApplyFacts(fakeSb(d(), seen) as never, "c-test");
      eq(seen.includes("conversation_stage_history"), false, "読まない"); eq(f.statusSource, undefined); eq(statusBeforeDocsOf(f), null);
    }));
    await it("書類だけの線が off の時は読まない（押下が線のまま）", async () => withEnv({ APPLICATION_LINE_STATUS_NEEDS_DOCS: "on" }, async () => {
      const seen: string[] = [];
      const f = await loadPostApplyFacts(fakeSb(d(), seen) as never, "c-test");
      eq(seen.includes("conversation_stage_history"), false); eq(statusBeforeDocsOf(f), null);
    }));
    await it("申込中でない会話は読まない（余計なクエリなし）", async () => withEnv(ON, async () => {
      const seen: string[] = [];
      await loadPostApplyFacts(fakeSb(d({ conv: conv({ status: "viewing" }) }), seen) as never, "c-test");
      eq(seen.includes("conversation_stage_history"), false);
    }));
    await it("出所が読めない・書類の印が読めない・上限で見つからない時は今まで通り止める", async () => withEnv(ON, async () => {
      eq(statusBeforeDocsOf(await loadPostApplyFacts(fakeSb(d({ histError: true })) as never, "c")), null, "出所");
      eq(statusBeforeDocsOf(await loadPostApplyFacts(fakeSb(d({ marksError: true })) as never, "c")), null, "印");
      const many = Array.from({ length: STATUS_DOC_MARK_CAP }, (_, i) => ({ created_at: new Date(Date.parse(PUSH) + (i + 1) * 60_000).toISOString(), text: "[画像]", image_type: "property" }));
      eq(statusBeforeDocsOf(await loadPostApplyFacts(fakeSb(d({ marks: many })) as never, "c")), null, "上限");
    }));
    await it("書類の印の通・本人確認書類・記入済みフォーム・保証人の値があれば今まで通り", async () => withEnv(ON, async () => {
      eq(statusBeforeDocsOf(await loadPostApplyFacts(fakeSb(d({ marks: [{ created_at: DOC, text: "[画像] 収入証明書（給与明細）", image_type: null }] })) as never, "c")), null, "印");
      eq(statusBeforeDocsOf(await loadPostApplyFacts(fakeSb(d({ docs: [DOC] })) as never, "c")), null, "書類");
      eq(statusBeforeDocsOf(await loadPostApplyFacts(fakeSb(d({ forms: [{ created_at: DOC, text: FORM }] })) as never, "c")), null, "フォーム");
      eq(statusBeforeDocsOf(await loadPostApplyFacts(fakeSb(d({ forms: [{ created_at: DOC, text: "緊急連絡先\n父 山田一郎\n090-1111-2222" }] })) as never, "c")), null, "保証人の値");
    }));
    await it("screening の同期で申込中の会話は今まで通り", async () => withEnv(ON, async () => {
      eq(statusBeforeDocsOf(await loadPostApplyFacts(fakeSb(d({ hist: [histRow({ trigger: "sync_screening" })] })) as never, "c")), null);
    }));
  });

  await describe("入口の関数（bg-async・brain-core から）", async () => {
    const d = (o: Partial<Data> = {}): Data => ({ conv: conv(), pushes: [PUSH], docs: [], forms: [], hist: [histRow()], marks: [], ...o });
    await it("下書きの入口: on で当たれば押下の前の status・off と申込中でない時は読まずに null", async () => {
      await withEnv(ON, async () => eq(await statusBeforeDocsForDraft(fakeSb(d()) as never, "c", "applying"), "viewing"));
      await withEnv({ APPLICATION_LINE_DOCS_ONLY: "on" }, async () => { const seen: string[] = []; eq(await statusBeforeDocsForDraft(fakeSb(d(), seen) as never, "c", "applying"), null); eq(seen.length, 0, "読まない"); });
      await withEnv(ON, async () => { const seen: string[] = []; eq(await statusBeforeDocsForDraft(fakeSb(d(), seen) as never, "c", "proposing"), null); eq(seen.length, 0, "読まない"); });
    });
    await it("読みで例外でも null（今まで通り止める）・ブレインはそのままの status", async () => withEnv(ON, async () => {
      const broken = { from() { throw new Error("db down"); } };
      eq(await statusBeforeDocsForDraft(broken as never, "c", "applying"), null);
      eq(await brainStatusBeforeDocs(broken as never, "c", "applying"), "applying");
    }));
    await it("ブレイン: 当たれば押下の前の status・当たらなければそのまま", async () => withEnv(ON, async () => {
      eq(await brainStatusBeforeDocs(fakeSb(d()) as never, "c", "applying"), "viewing");
      eq(await brainStatusBeforeDocs(fakeSb(d({ docs: [DOC] })) as never, "c", "applying"), "applying");
      eq(await brainStatusBeforeDocs(fakeSb(d()) as never, "c", null), null);
    }));
  });

  await describe("配線（呼び出しの形）", async () => {
    const root = join(__dirname, "..", "..", "..");
    const src = (p: string) => readFileSync(join(root, p), "utf8");
    await it("bg-async: status の止めの中で、2番手でない時だけ押下の前の status を読み、無ければ止める", () => {
      const s = src("app/api/generate-draft-bg-async/route.ts");
      const i = s.indexOf("if (BG_ASYNC_SKIP_STATUSES.has(conv.status as string)) {"), j = s.indexOf("const beforeDocs = par ? null : await statusBeforeDocsForDraft(db, convId, conv.status as string);");
      eq(i > 0 && j > i && j - i < 800, true, "止めの中");
      eq(s.includes("if (!par && !beforeDocs) { logSkip(\"status\""), true, "無ければ止める");
      eq(s.includes("parallelState = beforeDocs ?? effectiveStatusForParallel(conv.status as string, true);"), true, "status を渡す");
    });
    await it("bg-async: 下書きが残っている時のブレインの回し直し（already_has_draft）も、押下の前の会話は申込前と同じく回す（#1516）", () => {
      const s = src("app/api/generate-draft-bg-async/route.ts");
      const a = s.indexOf("if (conv.ai_draft && conv.ai_draft !== \"[AIX誘導中]\""), b = s.indexOf("return NextResponse.json({ ok: true, skipped: \"already_has_draft\" });");
      const c = s.indexOf("&& (!BG_ASYNC_SKIP_STATUSES.has(conv.status as string) || !!(await statusBeforeDocsForDraft(db, convId, conv.status as string)));");
      eq(a > 0 && c > a && c < b, true, "下書きが残っている時の道の中");
      eq(c < s.indexOf("logSkip(\"already_has_draft\""), true, "記録より前に決める");
      eq(s.slice(a, b).includes("&& !BG_ASYNC_SKIP_STATUSES.has(conv.status as string);"), false, "前の形（申込中は回さない）が残っていない");
    });
    await it("ブレインの関所: 書類だけの線の読みの直後に当たれば関所に入れない", () => {
      const s = src("app/lib/post-apply-brain-gate-server.ts");
      const i = s.indexOf("if (inGate && docsOnly) {"), j = s.indexOf("if (statusAixApplyBeforeDocs(pf)) return null;");
      eq(i > 0 && j > i && j - i < 400, true);
    });
    await it("brain-core: 2番手の読みの後の1行だけ（ブレインに渡す status）", () => {
      const s = src("app/lib/brain-core.ts");
      const lines = s.split(/\r?\n/).filter((l) => l.includes("brainStatusBeforeDocs"));
      eq(lines.length, 1, "1行");
      eq(lines[0].trim().startsWith("if (!parallelSecond) brainStatus = await (await import(\"@/app/lib/post-apply\")).brainStatusBeforeDocs(supabase, conversationId, brainStatus);"), true);
      eq(s.indexOf("let parallelSecond = false;") < s.indexOf("brainStatusBeforeDocs") && s.indexOf("brainStatusBeforeDocs") < s.indexOf("analyzeConversation(conversationId, isUrgent, brainStatus"), true, "順");
    });
    await it("generate-reply: bg-async が押下の前の status で頼んだ時だけ申込以降の切り替えを外す", () => {
      const s = src("app/api/generate-reply/route.ts");
      eq(s.includes("postApplyConversation = r.postApply && !parallelSecondActive(facts) && !(statusAixApplyBeforeDocs(facts) && !DRAFT_SKIP_STATUSES.has((state ?? \"\").trim()));"), true);
    });
  });

  console.log(`\napplication-status-needs-docs: ${passed} pass / ${failed} fail`);
  if (failed) { for (const f of failures) console.log(`  ✗ ${f}`); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
