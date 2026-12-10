// scripts/audit-brain-direction-loss.ts — ブレインの方向にある手が下書きで消え、スタッフの送った文にはある番を、決まり（型・行）ごとに数える（夜だけ・読むだけ・LLM なし）
//
// 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 17:13「ぶつかっておかしくなっている文がほかにも大量に・調べこんで改善」・KB 5c6adef9）。
//   台帳は scripts/lib/brain-direction-weakeners.ts（W01〜W32・F の brain-override-ledger の P02 を割り、F に無い物を足した）。
//   送った例（ai_reply_examples）の reply_context_snapshot（生成の時の控え）を読む:
//     手＝ブレインの方向にある 内覧／見積／探す／確認の約束／申込／電話／〇〇を受け止め（受け入れ方）
//     数える番＝手が方向にあり、下書き（ai_draft）に無く、スタッフの送った文にある番
//     どこで消えたか: 生成の素の文（postprocess.rawGen[0]）に無い＝生成の前の決まり（W の行）／素の文にあり下書きに無い＝出口・最終チェック（F の X・F の行・exit 名で出す）
//     生成で消えた番の当て: 方向の勝ち手（directionWinner）＋往復の型の ruleId＋その番に当たった縛り（160字切り・字数・1つだけ・型の禁止・内覧の止め）
//   出す: 型・行ごとの件数と実例 3つ（会話 id 頭8字・送った例 id 頭8字）。本文は --list の時だけ（目で読む）。DeepSeek・LLM には何も渡さない。
// 実行（夜 22〜8時 JST・--force で外す）:
//   npx tsx --env-file=.env.local scripts/audit-brain-direction-loss.ts [--days=30] [--list] [--json=<外のパス>] [--write]
//   npx tsx scripts/audit-brain-direction-loss.ts --self-test
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { PAIR_MATRIX } from "../app/lib/reply-context";
import { WEAKENERS, lostHands, textHas, handPosInDirection, directionWinner, lengthMax, ONE_ONLY_RE, dirHands, type Hand } from "./lib/brain-direction-weakeners";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const flag = (k: string) => process.argv.includes(`--${k}`);
const TEST_IDS = new Set(["dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"]);
const HAND_JA: Record<Hand, string> = { viewing: "内覧", estimate: "見積", pickup: "探す", check: "確認の約束", apply: "申込", phone: "電話", accept: "受け止め" };
const MUSTNOT_HAND: Partial<Record<Hand, RegExp>> = { viewing: /内覧|内見/, apply: /申込/, pickup: /別物件|物件追加|ピックアップ|再ピックアップ/, check: /確認宣言|再確認/, estimate: /見積|割引/ };

export type LossItem = { exId: string; conv: string; at: string; hand: Hand; stage: "gen" | "exit" | "unknown"; keys: string[]; winner: string; rule: string | null; exit: string | null };

/** 1つの送った例 → 消えた手ごとの当て（純関数） */
export function lossOfRow(r: Row): LossItem[] {
  const s: Row = r.snap ?? {};
  const dir = String(s.brainReplyDirection ?? "");
  const draft = String(r.ai_draft ?? "");
  const sent = String(r.sent_reply ?? "");
  if (!dir || !draft || !sent || draft.length >= 295) return []; // 下書きは 300字で切れて残る＝切れた番は判定しない
  const lost = lostHands(dir, draft, sent);
  if (!lost.length) return [];
  const raw = String((Array.isArray(s.postprocess?.rawGen) ? s.postprocess.rawGen[0] : "") ?? "");
  const eff = String(s.effectiveReplyDirection ?? "");
  const win = directionWinner(s);
  const rule = PAIR_MATRIX.find((p) => p.id === win.rule) ?? null;
  const edits: Row[] = Array.isArray(s.postprocess?.exitEdits) ? s.postprocess.exitEdits : [];
  const draftHands = dirHands(dir).filter((h) => textHas(h, draft, dir));
  return lost.map((hand) => {
    const keys: string[] = [];
    let stage: LossItem["stage"] = "unknown"; let exit: string | null = null;
    if (raw && textHas(hand, raw, dir)) {
      stage = "exit";
      const e = edits.find((x) => (x.removed ?? []).some((t: string) => textHas(hand, t, dir)) && !(x.added ?? []).some((t: string) => textHas(hand, t, dir)));
      exit = e ? String(e.exit) : "（記録に無い出口）";
    } else if (raw) {
      stage = "gen";
      keys.push(`方向:${win.id}${win.rule ? `:${win.rule}` : ""}`);
      const pos = handPosInDirection(hand, dir);
      if (pos >= 160) keys.push("W18:160字切り");
      const max = lengthMax(rule?.length);
      if (max && sent.length > max && draft.length <= max + 10) keys.push(`W23:字数${max}`);
      if (ONE_ONLY_RE.test(eff) && draftHands.length >= 1) keys.push("W24:1つだけ");
      const mn = MUSTNOT_HAND[hand];
      if (rule && mn && rule.mustNot.some((x) => mn.test(x))) keys.push(`W25:型の禁止`);
      if (/内覧の依頼ではない/.test(eff)) keys.push("W21:内覧の止め");
    }
    return { exId: String(r.id).slice(0, 8), conv: String(r.conversation_id ?? "").slice(0, 8), at: String(r.created_at ?? ""), hand, stage, keys, winner: win.id, rule: win.rule, exit };
  });
}

function selfTest() {
  const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) process.exitCode = 1; };
  // はたけ 54f412ce の送った例 2894d969（12/10 17:08・名前は〇〇）
  const hatake = { id: "2894d969", conversation_id: "54f412ce", created_at: "2026-12-10T08:08:55Z",
    ai_draft: "かしこまりました！！\n1月ご入居ですと、先ほどのお部屋は1月でご入居出来る日程を管理会社に確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！",
    sent_reply: "かしこまりました！！\n1月ご入居ですとご入居日間に合います😊！！\n\nよろしければ一度お部屋ご内覧如何でしょうか！\n〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます！！",
    snap: { brainReplyDirection: "お客様の1月入居のご希望を受け止め、1月ご入居で進めるために管理会社へ確認し、お客様のご都合に合わせて内覧の段取りをご案内する流れにする",
      effectiveReplyDirection: "我々が募集状況・確認の結果を報告した直後の返し。報告済みの内容を再宣言せず、お客様の返答の中身に直接答えてから次の一手を1つだけ宣言する。…60〜130字。必須要素: 1.次の一手 or 直接回答。禁止: 募集状況の再確認宣言（報告済み）／具体的な候補日時の提示（AIX 専用） brain方向性（参考）:「お客様の1月入居のご希望を受け止め…」",
      turnPair: { ruleId: "CR_ANY", precedence: "after_wait" },
      postprocess: { rawGen: ["かしこまりました！！\n1月ご入居ですと、〇〇の1月で入居出来る日程を管理会社に確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！"], exitEdits: [] } } };
  const L = lossOfRow(hatake);
  ok(L.length === 1 && L[0].hand === "viewing", `はたけ: 消えた手は内覧だけ（${L.map((x) => x.hand).join(",")}）`);
  ok(L[0]?.stage === "gen", "はたけ: 生成で消えた（素の文にも無い）");
  ok(L[0]?.winner === "W14" && L[0]?.rule === "CR_ANY", `はたけ: 方向の勝ち手は W14 CR_ANY（${L[0]?.winner} ${L[0]?.rule}）`);
  ok(!!L[0]?.keys.includes("W24:1つだけ"), `はたけ: 1つだけの縛りが当たる（${L[0]?.keys.join(",")}）`);
  ok(!L[0]?.keys.some((k) => k.startsWith("W23")), "はたけ: 送った文は字数の上限130の内（字数でなく1つだけの縛りが原因）");
  // 出口で消えた番
  const ex = lossOfRow({ ...hatake, snap: { ...hatake.snap, postprocess: { rawGen: ["…確認させて頂きます！！\nよろしければご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！"], exitEdits: [{ exit: "final_check_revision", removed: ["よろしければご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！"], added: [] }] } } });
  ok(ex[0]?.stage === "exit" && ex[0]?.exit === "final_check_revision", "出口で消えた番は exit 名を出す");
  // 下書きにも内覧があれば数えない
  ok(lossOfRow({ ...hatake, ai_draft: hatake.ai_draft + "\nお部屋ご案内させて頂きます！！" }).length === 0, "下書きに手があれば数えない");
  ok(WEAKENERS.length >= 30 && new Set(WEAKENERS.map((w) => w.id)).size === WEAKENERS.length, `台帳の行 ${WEAKENERS.length}・id は重ならない`);
}

async function main() {
  if (flag("self-test")) return selfTest();
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 8 && h < 22 && !flag("force")) { console.log(`昼（JST ${h}時）は数えない（夜 22〜8時・--force で外す）`); return; }
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const items: LossItem[] = []; const byId = new Map<string, Row>();
  let scanned = 0, withDir = 0;
  for (let p = 0; p < 60; p++) {
    const { data, error } = await sb.from("ai_reply_examples")
      .select("id, created_at, conversation_id, sent_reply, ai_draft, snap:reply_context_snapshot")
      .gte("created_at", since).order("created_at").range(p * 250, p * 250 + 249);
    if (error) { console.log(`⚠ ${error.message}`); break; }
    for (const r of (data ?? []) as Row[]) {
      if (TEST_IDS.has(r.conversation_id)) continue;
      scanned++;
      if (r.snap?.brainReplyDirection) withDir++;
      const L = lossOfRow(r);
      if (L.length) { items.push(...L); if (flag("list")) byId.set(String(r.id).slice(0, 8), r); }
    }
    if ((data ?? []).length < 250) break;
  }
  const convs = new Set(items.map((x) => x.conv));
  console.log(`=== ブレインの方向の手が下書きで消え、送った文にある番（${days}日）===`);
  console.log(`送った例 ${scanned}・ブレインの方向あり ${withDir}・消えた手 ${items.length}（送った例 ${new Set(items.map((x) => x.exId)).size}・会話 ${convs.size}）`);
  const hands = new Map<string, number>(); for (const x of items) hands.set(HAND_JA[x.hand], (hands.get(HAND_JA[x.hand]) ?? 0) + 1);
  console.log(`手ごと: ${[...hands].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")}`);
  const st = { gen: items.filter((x) => x.stage === "gen").length, exit: items.filter((x) => x.stage === "exit").length, unknown: items.filter((x) => x.stage === "unknown").length };
  console.log(`どこで: 生成で消えた ${st.gen}・出口／最終チェックで消えた ${st.exit}・素の文の控え無し ${st.unknown}`);
  const group = (keyOf: (x: LossItem) => string[]) => {
    const m = new Map<string, LossItem[]>();
    for (const x of items) for (const k of keyOf(x)) m.set(k, [...(m.get(k) ?? []), x]);
    return [...m].sort((a, b) => b[1].length - a[1].length);
  };
  const ex3 = (xs: LossItem[]) => [...new Map(xs.map((x) => [x.conv, x])).values()].slice(0, 3).map((x) => `${x.conv}/${x.exId}(${HAND_JA[x.hand]})`).join("・");
  const wName = (k: string) => { const id = k.split(":")[k.startsWith("方向:") ? 1 : 0]; return WEAKENERS.find((w) => w.id === id)?.name.slice(0, 40) ?? (id === "brain" ? "ブレインの方向がそのまま（型以外で消えた）" : ""); };
  console.log("\n--- 生成で消えた: 方向の勝ち手（型・行）ごと ---");
  for (const [k, xs] of group((x) => (x.stage === "gen" ? [x.keys[0]] : []))) console.log(`  ${k.padEnd(26)} ${String(xs.length).padStart(4)}  ${wName(k)}  例 ${ex3(xs)}`);
  console.log("\n--- 生成で消えた: その番に当たった縛り（重なりあり）---");
  for (const [k, xs] of group((x) => (x.stage === "gen" ? x.keys.slice(1) : []))) console.log(`  ${k.padEnd(26)} ${String(xs.length).padStart(4)}  例 ${ex3(xs)}`);
  console.log("\n--- 出口／最終チェックで消えた: exit 名ごと（F の台帳 X・F の行で突き合わせる）---");
  for (const [k, xs] of group((x) => (x.stage === "exit" ? [x.exit ?? "?"] : []))) console.log(`  ${k.padEnd(26)} ${String(xs.length).padStart(4)}  例 ${ex3(xs)}`);
  if (flag("list")) {
    console.log("\n--- 実例（目で読む）---");
    for (const [id, r] of byId) {
      const L = items.filter((x) => x.exId === id);
      console.log(`■ ${id} ${L[0].conv} ${L[0].at.slice(0, 16)} 手[${L.map((x) => HAND_JA[x.hand]).join(",")}] ${L[0].stage} ${L[0].keys.join(" ")} ${L[0].exit ?? ""}`);
      console.log(`  方向: ${String(r.snap?.brainReplyDirection ?? "").slice(0, 200)}`);
      console.log(`  下書き: ${String(r.ai_draft ?? "").replace(/\s+/g, " ").slice(0, 200)}`);
      console.log(`  送った: ${String(r.sent_reply ?? "").replace(/\s+/g, " ").slice(0, 200)}`);
    }
  }
  const out = arg("json", "");
  if (out) writeFileSync(out, JSON.stringify(items, null, 1));
  if (flag("write")) {
    const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const q = [
      { metric: "brain_dir_loss:all", scope: "all", value: items.length, n: withDir, detail: { days, stage: st, hands: Object.fromEntries(hands) } },
      ...group((x) => (x.stage === "gen" ? [x.keys[0]] : [`exit:${x.exit ?? "?"}`])).slice(0, 25).map(([k, xs]) => ({ metric: "brain_dir_loss:by", scope: k.slice(0, 60), value: xs.length, n: items.length, detail: { examples: ex3(xs) } })),
    ].map((r) => ({ day, source: "scripts/audit-brain-direction-loss.ts", ...r }));
    const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
    console.log(error ? `quality_daily: ${error.message}` : `quality_daily に ${q.length}行（${day}）`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
