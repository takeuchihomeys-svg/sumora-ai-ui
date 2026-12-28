// app/lib/second-pref-view.ts — 第一希望と第二希望を独立した項目として名前を付けて並べる（純関数・画面からも読む・2026-12-27 統括役）
//   竹内さん 12/27「拡張ツールのお客さん一覧のところどくりつさせる　○○さん（第一希望）　○○さん（第二希望）のように」（KB 05e032a2）
//   ⚠ 画面（"use client"）からも import する＝switch-stage・node: を import しない。スイッチ（SECOND_PREF_CHILD）は呼ぶ側（API）が見る
//   第二希望の行＝profile_label「第二希望」かつ parent_customer_id（第一希望の行）。会話・LINE は第一希望の行の物を使う
//   2026-12-28 作業員W1（#2024 ③・竹内さん 12/28 14時台・KB b85c5702）: 第三希望の行＝profile_label「第三希望」かつ parent_customer_id（第二希望の行と同じ子の行の印）。
//   一覧の並びは第一→第二→第三。印 pref_rank（1・2・3）と third_pref_child_id を足す（v5 2.3 の名前はそのまま）
export const SECOND_PREF_LABEL = "第二希望";
export const FIRST_PREF_LABEL = "第一希望";
/** 2026-12-28: 第三希望の行（お客様が「第三希望」と書いた人だけ） */
export const THIRD_PREF_LABEL = "第三希望";
/** 子の行の名札（段の順＝一覧の並びの順） */
export const PREF_CHILD_LABELS: ReadonlyArray<string> = [SECOND_PREF_LABEL, THIRD_PREF_LABEL];

export type PrefRowLike = { id: string; customer_name?: string | null; profile_label?: string | null; parent_customer_id?: string | null };
/** 子の行の一覧の1件（label 無し＝第二希望＝12/27 の形のまま） */
export type PrefChildLink = { id: string; parent_customer_id: string; hold?: string | null; label?: string | null };
export type PrefFields = {
  /** 第一希望（子の行がある人）／第二希望（第二希望の行）／第三希望（第三希望の行）／null（子の行の無い人・今まで通り） */
  pref_label: "第一希望" | "第二希望" | "第三希望" | null;
  /** 2026-12-28: 段の番号（1＝子の行がある第一希望の行・2＝第二希望の行・3＝第三希望の行・null＝子の行の無い人） */
  pref_rank: 1 | 2 | 3 | null;
  /** 一覧に出す名前（「○○（第一希望）」「○○（第二希望）」「○○（第三希望）」・子の行の無い人は今の名前のまま） */
  display_name: string;
  /** 第一希望の行に: 第二希望の行の id */
  second_pref_child_id: string | null;
  /** 2026-12-28: 第一希望の行に: 第三希望の行の id */
  third_pref_child_id: string | null;
  /** 第二希望・第三希望の行に: 第一希望の行の id（子の行の共通の印） */
  second_pref_parent_id: string | null;
  /** 第二希望・第三希望の行に: 探さない理由（読めない第二希望の場所 等）。null＝探してよい */
  second_pref_hold: string | null;
};

/** 第二希望の行か */
export function isSecondPrefRow(r: PrefRowLike | null | undefined): boolean {
  return !!r && r.profile_label === SECOND_PREF_LABEL && !!r.parent_customer_id;
}
/** 2026-12-28: 第三希望の行か */
export function isThirdPrefRow(r: PrefRowLike | null | undefined): boolean {
  return !!r && r.profile_label === THIRD_PREF_LABEL && !!r.parent_customer_id;
}
/** 2026-12-28: 子の行（第二希望・第三希望）か */
export function isPrefChildRow(r: PrefRowLike | null | undefined): boolean {
  return isSecondPrefRow(r) || isThirdPrefRow(r);
}
const childRankOf = (r: PrefRowLike): 2 | 3 => (isThirdPrefRow(r) ? 3 : 2);
const linkLabelOf = (l: PrefChildLink): string => l.label ?? SECOND_PREF_LABEL;

/** 名前の終わりの（…）を外した元の名前（「（第一希望）」「（第二希望）」「（第三希望）」も外す） */
export function baseNameOf(name: string | null | undefined): string {
  return String(name ?? "").replace(/（[^）]*）$/, "").trim() || "お客様";
}

/**
 * 行ごとの第一希望・第二希望・第三希望の印（純関数）。links＝子の行の一覧（同じ人の第二希望・第三希望はそれぞれ1つ）。
 *   子の行の無い人は pref_label null・display_name は今の名前のまま（第二希望があると誤解させない・竹内さん 12/27）
 */
export function prefFieldsOf(r: PrefRowLike, links: ReadonlyArray<PrefChildLink>): PrefFields {
  if (isPrefChildRow(r)) {
    const own = links.find((l) => l.id === r.id);
    const rank = childRankOf(r);
    const label = rank === 3 ? THIRD_PREF_LABEL : SECOND_PREF_LABEL;
    return {
      pref_label: label, pref_rank: rank, display_name: `${baseNameOf(r.customer_name)}（${label}）`,
      second_pref_child_id: null, third_pref_child_id: null, second_pref_parent_id: String(r.parent_customer_id), second_pref_hold: own?.hold ?? null,
    };
  }
  const kids = r.parent_customer_id ? [] : links.filter((l) => l.parent_customer_id === r.id);
  const second = kids.find((l) => linkLabelOf(l) === SECOND_PREF_LABEL) ?? null;
  const third = kids.find((l) => linkLabelOf(l) === THIRD_PREF_LABEL) ?? null;
  if (second || third) {
    return {
      pref_label: FIRST_PREF_LABEL, pref_rank: 1, display_name: `${baseNameOf(r.customer_name)}（${FIRST_PREF_LABEL}）`,
      second_pref_child_id: second?.id ?? null, third_pref_child_id: third?.id ?? null, second_pref_parent_id: null, second_pref_hold: null,
    };
  }
  return { pref_label: null, pref_rank: null, display_name: String(r.customer_name ?? ""), second_pref_child_id: null, third_pref_child_id: null, second_pref_parent_id: null, second_pref_hold: null };
}

/** 行に印を足す（元の行は書き換えない） */
export function withPrefFields<T extends PrefRowLike>(rows: ReadonlyArray<T>, links: ReadonlyArray<PrefChildLink>): Array<T & PrefFields> {
  return rows.map((r) => ({ ...r, ...prefFieldsOf(r, links) }));
}

/** 物件出しで動いている状態（新規問い合わせ・毎日物件出し・物件出し）。これ以外（申込・成約・失注・写し 等）は止まっている */
export const ACTIVE_SEARCH_STATUSES: ReadonlySet<string> = new Set(["new_inquiry", "hot", "property_search"]);
/**
 * 第二希望の行の状態（純関数）: 第一希望の行が止まっている状態（申込・成約・失注 等）ならその状態にする＝申込した人の第二希望を探さない。
 *   第一希望の行が動いている時は第二希望の行の自分の状態（スタッフが第二希望だけ止めた時はそれ）。第三希望の行も同じ
 */
export function effectiveSecondPrefStatus(own: string | null, parent: string | null | undefined): string | null {
  if (parent && !ACTIVE_SEARCH_STATUSES.has(parent)) return parent;
  return own;
}

/**
 * 並び（純関数）: 第二希望・第三希望の行を第一希望の行のすぐ後ろへ（第一→第二→第三・ほかの並びは変えない）。
 *   第一希望の行がこの一覧に無い子の行は、今の場所のまま（隠さない）
 */
export function groupSecondPrefRows<T extends PrefRowLike>(rows: ReadonlyArray<T>): T[] {
  const ids = new Set(rows.map((r) => String(r.id)));
  const kids = new Map<string, T[]>();
  for (const r of rows) {
    if (!isPrefChildRow(r) || !ids.has(String(r.parent_customer_id))) continue;
    const k = String(r.parent_customer_id);
    kids.set(k, [...(kids.get(k) ?? []), r]);
  }
  const out: T[] = [];
  for (const r of rows) {
    if (isPrefChildRow(r) && ids.has(String(r.parent_customer_id))) continue;
    out.push(r);
    // 同じ人の子の行は段の順（第二→第三）。同じ段の中は一覧の並びのまま（sort は安定）
    for (const c of [...(kids.get(String(r.id)) ?? [])].sort((a, b) => childRankOf(a) - childRankOf(b))) out.push(c);
  }
  return out;
}

/**
 * 自動便（AIX（自動）の11時・17時）で単独に選ぶ行（純関数）: 第二希望の行を外す（竹内さん 12/27「第一希望で５件未満の場合のはAIX(自動）のうごき」KB 2f6fa4bb）。
 *   第二希望の行は、第一希望の回が5件未満の時だけ拡張が第一希望のすぐ後に回す（一覧・?id= の second_pref_child_id を見る）＝自動便が単独で積むと順番と5件の決まりが崩れる。
 *   2026-12-28 #2024 ③④: 第三希望の行も外す（第一＋第二で送れる物件が5件未満の時だけ回す・単独で積まない）。
 *   物置の行・ほかの子の行は今まで通り（ここで外さない）。スイッチ（SECOND_PREF_CHILD）は呼ぶ側が見る
 */
export function withoutSecondPrefRows<T extends PrefRowLike>(rows: ReadonlyArray<T>): T[] {
  return rows.filter((r) => !isPrefChildRow(r));
}
