// scripts/lib/__tests__/exam-rag-store-db.test.ts — 問題の目録を表に書く道（2027-01-02 統括役）
//   12/25〜01/01 の晩、q815・q861 の2問の字が絵文字の真ん中で切れて表が束ごと断り、その後ろの問題が1つも目録に入らず、台本は 0 で終わって見張りが緑だった。
//   ① 切った字が壊れない ② 1行の悪い札で後ろが落ちない・落ちた行だけが返る ③ 表が書けない時は手元に残り、表の読みで補われる ④ つなぎは 1,000行で切れない・1問の落ちで止まらない・前のつなぎが残る
//   ⑤ 台本と晩の段: 書けない物があれば 0 で終わらない
// 実行: npx tsx scripts/lib/__tests__/exam-rag-store-db.test.ts（DB も LLM も使わない・偽の表）
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "exam-rag-db-"));
process.env.EXAM_CACHE_DIR = tmp;
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
delete process.env.EXAM_RAG_STORE;

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info = "") => { if (ok) pass++; else { fail++; console.log(`✗ ${name}${info ? ` ${info}` : ""}`); } };

type Row = Record<string, unknown>;
const BAD = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
/** 偽の表: 1回 1,000行まで・壊れた字の束は丸ごと断る・目録に無い問題のつなぎは断る（本番の PostgREST と同じ断り方） */
function fakeDb(o: { down?: boolean } = {}) {
  const tables: Record<string, Map<string, Row>> = { exam_problem_index: new Map(), exam_problem_kb_links: new Map() };
  const keyOf = (table: string, r: Row) => (table === "exam_problem_index" ? String(r.id) : `${r.problem_id}|${r.kb_id}`);
  const calls = { upsert: 0 };
  const from = (table: string) => {
    const all = () => [...tables[table].values()].sort((a, b) => (keyOf(table, a) < keyOf(table, b) ? -1 : 1));
    const read = { order: () => read, limit: async (n: number) => ({ data: all().slice(0, Math.min(n, 1000)), error: null }), range: async (a: number, b: number) => ({ data: all().slice(a, Math.min(b + 1, a + 1000)), error: null }) };
    return {
      select: () => read,
      upsert: async (rows: Row[]) => {
        calls.upsert++;
        if (o.down) return { error: { message: "upstream connect error" } };
        if (rows.some((r) => Object.values(r).some((v) => typeof v === "string" && BAD.test(v)))) return { error: { message: "invalid input syntax for type json" } };
        if (table === "exam_problem_kb_links" && rows.some((r) => !tables.exam_problem_index.has(String(r.problem_id)))) return { error: { message: "violates foreign key constraint" } };
        for (const r of rows) tables[table].set(keyOf(table, r), { ...r });
        return { error: null };
      },
      delete: () => ({
        eq: (_c: string, pid: string) => {
          const run = (keep: string[]) => { for (const [k, r] of [...tables[table]]) if (r.problem_id === pid && !keep.includes(String(r.kb_id))) tables[table].delete(k); return { error: null }; };
          return { not: async (_k: string, _op: string, list: string) => run(list.replace(/[()]/g, "").split(",")), then: (f: (v: unknown) => unknown) => Promise.resolve(run([])).then(f) };
        },
      }),
    };
  };
  return { sb: { from } as never, tables, calls };
}

(async () => {
  const R = await import("../exam-rag");
  const S = await import("../exam-rag-store");

  // ① 切り方
  const long = "あ".repeat(299) + "🙇" + "い";
  t("前提: .slice(0, 300) は絵文字の真ん中で切れる", BAD.test(long.slice(0, 300)));
  t("cardText は壊れた字を残さない・300字まで", !BAD.test(R.cardText(long, 300)) && R.cardText(long, 300).length === 299);
  t("cardText は NUL を外す・短い字はそのまま", R.cardText("a\u0000b🙇", 300) === "ab🙇");
  const mk = (id: string, staffText: string, customer = "ok") => R.cardOfProblem({ id, type: "t", customer, staffText, accept: ["返信"], context: [{ s: "staff", t: long }] }, { specHash: "h", stage: "brain", mask: (s) => s, files: [] });
  const c0 = mk("q1", long, long);
  t("札の言葉・直前のこちら・正解のどれも壊れない", !BAD.test(c0.words) && !BAD.test(c0.answer));

  // ② 1行の悪い札で後ろが落ちない
  {
    const rows = Array.from({ length: 120 }, (_, i) => i);
    const seen: number[] = [];
    const bad = await S.writeInBatches(rows, async (part) => { if (part.includes(60)) return "断り"; seen.push(...part); return null; }, 50);
    t("束が落ちたら1行ずつ: 悪い1行だけが返り、ほかの 119行は書けている", bad.length === 1 && bad[0].row === 60 && new Set(seen).size === 119, JSON.stringify(bad));
    let n = 0;
    const all = await S.writeInBatches(rows, async () => { n++; return "落ちた"; }, 50);
    t("表そのものが書けない時は最初の束で止める（120行を1行ずつ回さない）・全部を落ちた行で返す", all.length === 120 && n === 51, `n=${n} all=${all.length}`);
  }
  const db = fakeDb();
  const cards = Array.from({ length: 60 }, (_, i) => mk(`q${String(i + 1).padStart(3, "0")}`, `文${i}`));
  const broken = { ...cards[10], answer: long.slice(0, 300) }; // 直す前の切り方で出来た札
  const r1 = await S.saveCards(db.sb, [...cards.slice(0, 10), broken, ...cards.slice(11)]);
  t("表に 59 書けて、落ちた1問の名が返る", db.tables.exam_problem_index.size === 59 && r1.store === "db" && r1.failed.map((f) => f.id).join() === "q011" && /json/.test(r1.failed[0].why), JSON.stringify(r1));
  // ③ 表に無い札は手元で補う
  const back = await S.loadCards(db.sb);
  t("表に書けなかった札も読みに出る（手元の置き場で補う）", Object.keys(back).length === 60 && !!back.q011);
  t("手元の置き場には落ちた札だけを書く", Object.keys(JSON.parse(readFileSync(S.CARDS_FILE, "utf8")).cards).join() === "q011");
  const r2 = await S.saveCards(db.sb, [cards[10]]);
  t("直した札は次の晩に表へ入る", r2.failed.length === 0 && db.tables.exam_problem_index.size === 60);

  // ④ つなぎ
  const at = "2027-01-02T00:00:00Z";
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [cards[i].id, Array.from({ length: 25 }, (_, k) => ({ kbId: uuid(k), kind: "auto" as const, score: 0.5, at }))]));
  const l1 = await S.updateLinks(db.sb, () => many);
  const got = await S.loadLinks(db.sb);
  t("つなぎ 1,500本を全部読む（1回 1,000行で切れない）", l1.failed.length === 0 && Object.values(got).flat().length === 1500 && Object.keys(got).length === 60, `${Object.values(got).flat().length}`);
  const l2 = await S.updateLinks(db.sb, (cur) => ({ ...cur, q_none: [{ kbId: uuid(1), kind: "auto", score: 0.9, at }], q060: [{ kbId: uuid(99), kind: "auto", score: 0.9, at }] }));
  const got2 = await S.loadLinks(db.sb);
  t("目録に無い問題のつなぎが落ちても、後ろの問題は書ける・落ちた問題の名が返る", l2.failed.map((f) => f.id).join() === "q_none" && got2.q060.map((l) => l.kbId).join() === uuid(99), JSON.stringify(l2));
  const bad = fakeDb(); await S.saveCards(bad.sb, cards.slice(0, 1)); await S.updateLinks(bad.sb, () => ({ q001: [{ kbId: uuid(1), kind: "fixed", score: 1, at }] }));
  const l3 = await S.updateLinks(bad.sb, () => ({ q001: [{ kbId: `${uuid(2)}\uD83D`, kind: "auto", score: 0.5, at }] }));
  t("書けなかった問題の前のつなぎは残る（先に書いてから余りを消す）", l3.failed.length === 1 && (await S.loadLinks(bad.sb)).q001?.[0].kbId === uuid(1), JSON.stringify(l3));

  // ⑤ 台本と晩の段（字の試し）
  const src = readFileSync(join(__dirname, "..", "..", "exam-rag.ts"), "utf8");
  t("台本は書けない物があれば 3 で終わる", /st\.failed\.length/.test(src) && /process\.exitCode = 3/.test(src) && /need-db/.test(src));
  const near = readFileSync(join(__dirname, "..", "..", "exam-near-resolve.ts"), "utf8");
  t("手元へ写す台本は loadCards の答え（手元の補い込み）を写す", /const cards = await loadCards\(/.test(near));

  rmSync(tmp, { recursive: true, force: true });
  console.log(`exam-rag-store-db: ${pass} OK・${fail} NG`);
  process.exit(fail ? 1 : 0);
})();
