// scripts/lib/kb-sit-score.ts — 状況の表の物差しの計算（純関数。読むのは scripts/kb-sit-score.ts と晩の札付け）
//   2027-01-02 統括役（台帳 #2304）
import type { KbSituation } from "../../app/lib/brain-kb-situation";

/** 札の AIX の書き方（ボタン名・コード・日本語がばらばら）→ 正解の AIX の種類 */
const AIX_WORDS: ReadonlyArray<readonly [string, RegExp]> = [
  ["property_send", /ピックアップ|pickup|property_send|全力サポート/], ["property_recommendation", /オススメ|recommend/], ["estimate_sheet", /見積|estimate/],
  ["property_check_result", /物件確認|物件について|確認した|property_check|mgmt|about_|sent_|管理会社|申込状況|確認します/], ["greeting_viewing", /内覧挨拶|greeting/],
  ["viewing_invite", /内覧(?!挨拶)|viewing_(?:invite|guide)/], ["meeting_place", /待ち合わせ|meeting/], ["phone_call", /電話|phone/], ["cost", /初期費用について|初期費用を説明|cost_/],
  ["condition_hearing", /条件ヒアリング|condition_hearing/], ["application_push", /申込へ|application/], ["guarantor_info", /保証会社|審査について|guarantor/],
];
export const aixKindsOf = (s: string | null | undefined): string[] => AIX_WORDS.filter(([, re]) => re.test(String(s ?? ""))).map(([k]) => k);

/** 決めの向きが正解の一手（accept: 返信／2段:…／AIX:…）のどれかと合うか */
export function situationCompat(s: Pick<KbSituation, "action" | "aix">, accept: readonly string[]): boolean {
  if (s.action === "reply") return accept.some((a) => a.startsWith("返信"));
  if (s.action === "promise") return accept.some((a) => a.startsWith("2段"));
  if (s.action !== "aix") return false;
  const A = accept.filter((a) => a.startsWith("AIX")); if (!A.length) return false;
  const c = aixKindsOf(s.aix); if (!c.length) return true;
  return A.some((a) => a === "AIX" || a === "AIX:左右" || c.some((k) => a.includes(k)) || (a === "AIX:物件" && (c.includes("property_send") || c.includes("property_recommendation"))) || (/cost_/.test(a) && c.includes("cost")));
}

export type SitScoreRow = { problem: string; pulled: Array<{ id: string; fits: boolean }>; made: string[]; triggers: readonly string[] };
export type SitScore = { problems: number; reach: number; made: number; pulled: number; fits: number; helped: number; misled: number; none: number; worst: Array<{ id: string; n: number; ok: number }>; /** 決めごとの出た数と合った数（夜の札付けの関所が読む） */ use: Array<{ id: string; n: number; ok: number }>; line: string };
/** 割合（%・小数1桁）。母数 0 は 0 */
export const sitPct = (a: number, b: number): number => (b ? Math.round((1000 * a) / b) / 10 : 0);
export function summarizeSitScore(rows: readonly SitScoreRow[]): SitScore {
  let reach = 0, made = 0, pulled = 0, fits = 0, helped = 0, misled = 0, none = 0; const use = new Map<string, { n: number; ok: number }>();
  for (const r of rows) {
    const ids = new Set(r.pulled.map((p) => p.id)); made += r.made.length; reach += r.made.filter((i) => ids.has(i)).length;
    pulled += r.pulled.length; const ok = r.pulled.filter((p) => p.fits).length; fits += ok;
    if (!r.pulled.length) none++; else if (ok) helped++; else misled++;
    for (const p of r.pulled) { const u = use.get(p.id) ?? { n: 0, ok: 0 }; u.n++; if (p.fits) u.ok++; use.set(p.id, u); }
  }
  const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "-");
  // 的外れに出る決め: 5回以上出て、向きの合う割合が3割より低い物（出た数の多い順）＝札が広すぎる・決めどうしが食い違う・試験の正解が古い のどれか
  const worst = [...use].map(([id, u]) => ({ id, ...u })).filter((u) => u.n >= 5 && u.ok / u.n < 0.3).sort((a, b) => (b.n - b.ok) - (a.n - a.ok));
  return { problems: rows.length, reach, made, pulled, fits, helped, misled, none, worst, use: [...use].map(([id, u]) => ({ id, ...u })),
    line: `決めを生んだ番に届く ${reach}/${made}（${pct(reach, made)}）・引いた ${pulled} のうち向きが合う ${fits}（${pct(fits, pulled)}）・合う決めがある番 ${helped}・全部合わない番 ${misled}・1本も引かれない番 ${none}（${rows.length}問）` };
}
