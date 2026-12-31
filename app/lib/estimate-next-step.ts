// app/lib/estimate-next-step.ts — 見積書を送った後のお礼・前向きな返事の番の次の一手を、お客様の段と物件の状態で決める（純関数・DB/LLM なし）
//
// 2026-12-24 作業員W1（竹内さんの決め KB 14b7d9af・337c7690・owner_questions e9af6c50・40541c25）:
//   14b7d9af「内覧まだ→内覧へ・内覧は済んだが申込はまだ→申込へ・申込の経験あり→申込へ。送った部屋が退去予定でまだ見られない時は、内覧まだでも申込へ」
//   337c7690「申込したことある人＝このお部屋探しの中で、どこかのお部屋に申込をした事がある人（2番手・審査落ち・キャンセルも含む）・前回の契約者は含めない」
//   根拠（60日・見積の後のお礼だけの番 11番）: 申込の経験がある人はほかのスタッフも 3/3 で申込へ・内覧まだの人は内覧へ 0/6（何もなし3・扉だけ2・申込へ1）・
//   竹内さんの1番は退去予定の部屋で申込へ。
//   今の往復のセル ES_POSITIVE は「申込へは進めない（お客様が自分から申込を口にした時だけ申込の話をする）」（2026-09-12「見積書を送った後は申込へではない」）で、
//   内覧済み・申込の経験あり・退去予定の人にも内覧のご案内を必須にしていた＝古い決まりが新しい決めを上書きする型（CLAUDE.md 1.5 ③）。
//   お礼だけ（ack_only）の番は見積の後のセルが無く、決めがどこにも届いていなかった（材料が届いていない型 ①）。
//   ESTIMATE_NEXT_BY_STAGE（既定 off・段の表で読む）の時だけ、generate-reply が往復のセルを差し替える:
//     内覧へ → ES_POSITIVE（前向き・お礼だけの両方）／申込へ → ES_NEXT_APPLY（{applyOffer}・新しい内覧の打診はしない）
//   「このお部屋探し」の区切り: deal_outcomes の案件（episode_no）は審査落ち・キャンセルでも区切るので、そのままだと決めの「審査落ちも含む」とずれる
//   ＝最後に成約（result=won）した案件より後の案件のどれかに申込（applied_at）があれば申込の経験あり。今の案件の申込の記録（AIX【申込へ】・書類）も同じ線で数える。
type SwEnv = Record<string, string | undefined>;
export function estimateNextByStageOn(env: SwEnv = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: SwEnv, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("ESTIMATE_NEXT_BY_STAGE", env, { kind: "off" }) : (env.ESTIMATE_NEXT_BY_STAGE ?? "").trim().toLowerCase() === "on";
}

export type DealEpisodeRow = { episode_no: number; applied_at: string | null; result: string | null; ended_at?: string | null; won_at?: string | null };
const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);

/**
 * このお部屋探しの中で申込をした事があるか（337c7690）。
 *   rows: deal_outcomes（その会話の案件）・liveApplyAts: 今の会話の申込の記録の時刻（AIX【申込へ】・本人確認書類・記入済みの申込フォーム 等）
 *   前回の契約者（成約した案件）は含めない＝最後の成約の案件より後だけを見る
 */
export function appliedThisSearch(rows: ReadonlyArray<DealEpisodeRow>, liveApplyAts: ReadonlyArray<string | null | undefined> = []): { applied: boolean; why: string } {
  const won = rows.filter((r) => r.result === "won");
  const lastWonNo = won.length ? Math.max(...won.map((r) => r.episode_no)) : 0;
  const lastWonEnd = won.length ? Math.max(...won.map((r) => { const t = ms(r.won_at ?? r.ended_at ?? null); return Number.isFinite(t) ? t : -Infinity; })) : -Infinity;
  const inSearch = rows.filter((r) => r.episode_no > lastWonNo && r.applied_at);
  if (inSearch.length) return { applied: true, why: `案件${inSearch.map((r) => r.episode_no).join("・")}で申込あり${lastWonNo ? `（成約の案件${lastWonNo}より後）` : ""}` };
  const live = liveApplyAts.map(ms).filter((t) => Number.isFinite(t) && t > lastWonEnd);
  if (live.length) return { applied: true, why: `今の会話の申込の記録 ${live.length}件${lastWonNo ? `（成約の案件${lastWonNo}より後）` : ""}` };
  return { applied: false, why: lastWonNo ? `成約の案件${lastWonNo}より後に申込なし（前回の契約者は含めない）` : "申込の記録なし" };
}

/** 退去予定でまだ見られない部屋（確認の結果の状態・こちらの文の言い方） */
export const VACATING_STATUS = new Set(["vacating", "move_out_planned"]);
const VACATING_TEXT_RE = /退去予定|退去後(?:の)?(?:ご)?内覧|内覧(?:は|が)?(?:退去後|出来かね|できかね|出来ない|できない)|まだ(?:ご)?内覧(?:が|は)?(?:出来|でき)(?:ない|ません|かね)/;
export function vacatingRoom(o: { reportStatuses: ReadonlyArray<string | null | undefined>; staffTexts: ReadonlyArray<string | null | undefined> }): { vacating: boolean; why: string } {
  const st = o.reportStatuses.filter((x): x is string => !!x);
  if (st.length && st.every((x) => VACATING_STATUS.has(x))) return { vacating: true, why: "確認の結果が退去予定" };
  const hit = o.staffTexts.find((t) => VACATING_TEXT_RE.test(String(t ?? "")));
  if (hit) return { vacating: true, why: `こちらの文に「${VACATING_TEXT_RE.exec(String(hit))?.[0]}」` };
  return { vacating: false, why: "" };
}

export type EstimateNext = { step: "viewing" | "apply"; why: string };
/** 14b7d9af の一手（内覧済み・申込の経験あり・退去予定→申込へ／それ以外→内覧へ） */
export function estimateNextStep(o: { viewingDone: boolean; applied: boolean; vacating: boolean }): EstimateNext {
  if (o.applied) return { step: "apply", why: "申込の経験あり→申込へ（14b7d9af・337c7690）" };
  if (o.viewingDone) return { step: "apply", why: "内覧は済んだが申込はまだ→申込へ（14b7d9af）" };
  if (o.vacating) return { step: "apply", why: "退去予定でまだ見られない→内覧まだでも申込へ（14b7d9af）" };
  return { step: "viewing", why: "内覧まだ→内覧へ（14b7d9af）" };
}

/** 申込へのお誘いの1文（実送信の言い方「お気に召されましたらお申込しお部屋抑えさせて頂きます」・line-reply-prompts の型と同じ） */
export function applyOfferLiteral(customerName: string): string {
  const n = customerName ? `${customerName}さん` : "";
  return `${n}お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！`;
}
