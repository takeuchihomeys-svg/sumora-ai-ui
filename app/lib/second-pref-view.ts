// app/lib/second-pref-view.ts — 第一希望と第二希望を独立した項目として名前を付けて並べる（純関数・画面からも読む・2026-12-27 統括役）
//   竹内さん 12/27「拡張ツールのお客さん一覧のところどくりつさせる　○○さん（第一希望）　○○さん（第二希望）のように」（KB 05e032a2）
//   ⚠ 画面（"use client"）からも import する＝switch-stage・node: を import しない。スイッチ（SECOND_PREF_CHILD）は呼ぶ側（API）が見る
//   第二希望の行＝profile_label「第二希望」かつ parent_customer_id（第一希望の行）。会話・LINE は第一希望の行の物を使う
export const SECOND_PREF_LABEL = "第二希望";
export const FIRST_PREF_LABEL = "第一希望";

export type PrefRowLike = { id: string; customer_name?: string | null; profile_label?: string | null; parent_customer_id?: string | null };
export type PrefChildLink = { id: string; parent_customer_id: string; hold?: string | null };
export type PrefFields = {
  /** 第一希望（第二希望の行がある人）／第二希望（第二希望の行）／null（第二希望の無い人・今まで通り） */
  pref_label: "第一希望" | "第二希望" | null;
  /** 一覧に出す名前（「○○（第一希望）」「○○（第二希望）」・第二希望の無い人は今の名前のまま） */
  display_name: string;
  /** 第一希望の行に: 第二希望の行の id */
  second_pref_child_id: string | null;
  /** 第二希望の行に: 第一希望の行の id */
  second_pref_parent_id: string | null;
  /** 第二希望の行に: 探さない理由（読めない第二希望の場所 等）。null＝探してよい */
  second_pref_hold: string | null;
};

/** 第二希望の行か */
export function isSecondPrefRow(r: PrefRowLike | null | undefined): boolean {
  return !!r && r.profile_label === SECOND_PREF_LABEL && !!r.parent_customer_id;
}

/** 名前の終わりの（…）を外した元の名前 */
export function baseNameOf(name: string | null | undefined): string {
  return String(name ?? "").replace(/（[^）]*）$/, "").trim() || "お客様";
}

/**
 * 行ごとの第一希望・第二希望の印（純関数）。links＝第二希望の行の一覧（同じ人の第二希望は1つ）。
 *   第二希望の無い人は pref_label null・display_name は今の名前のまま（第二希望があると誤解させない・竹内さん 12/27）
 */
export function prefFieldsOf(r: PrefRowLike, links: ReadonlyArray<PrefChildLink>): PrefFields {
  if (isSecondPrefRow(r)) {
    const own = links.find((l) => l.id === r.id);
    return {
      pref_label: SECOND_PREF_LABEL, display_name: `${baseNameOf(r.customer_name)}（${SECOND_PREF_LABEL}）`,
      second_pref_child_id: null, second_pref_parent_id: String(r.parent_customer_id), second_pref_hold: own?.hold ?? null,
    };
  }
  const child = r.parent_customer_id ? null : links.find((l) => l.parent_customer_id === r.id) ?? null;
  if (child) {
    return {
      pref_label: FIRST_PREF_LABEL, display_name: `${baseNameOf(r.customer_name)}（${FIRST_PREF_LABEL}）`,
      second_pref_child_id: child.id, second_pref_parent_id: null, second_pref_hold: null,
    };
  }
  return { pref_label: null, display_name: String(r.customer_name ?? ""), second_pref_child_id: null, second_pref_parent_id: null, second_pref_hold: null };
}

/** 行に印を足す（元の行は書き換えない） */
export function withPrefFields<T extends PrefRowLike>(rows: ReadonlyArray<T>, links: ReadonlyArray<PrefChildLink>): Array<T & PrefFields> {
  return rows.map((r) => ({ ...r, ...prefFieldsOf(r, links) }));
}

/** 物件出しで動いている状態（新規問い合わせ・毎日物件出し・物件出し）。これ以外（申込・成約・失注・写し 等）は止まっている */
export const ACTIVE_SEARCH_STATUSES: ReadonlySet<string> = new Set(["new_inquiry", "hot", "property_search"]);
/**
 * 第二希望の行の状態（純関数）: 第一希望の行が止まっている状態（申込・成約・失注 等）ならその状態にする＝申込した人の第二希望を探さない。
 *   第一希望の行が動いている時は第二希望の行の自分の状態（スタッフが第二希望だけ止めた時はそれ）
 */
export function effectiveSecondPrefStatus(own: string | null, parent: string | null | undefined): string | null {
  if (parent && !ACTIVE_SEARCH_STATUSES.has(parent)) return parent;
  return own;
}

/**
 * 並び（純関数）: 第二希望の行を第一希望の行のすぐ後ろへ（ほかの並びは変えない）。
 *   第一希望の行がこの一覧に無い第二希望の行は、今の場所のまま（隠さない）
 */
export function groupSecondPrefRows<T extends PrefRowLike>(rows: ReadonlyArray<T>): T[] {
  const ids = new Set(rows.map((r) => String(r.id)));
  const kids = new Map<string, T[]>();
  for (const r of rows) {
    if (!isSecondPrefRow(r) || !ids.has(String(r.parent_customer_id))) continue;
    const k = String(r.parent_customer_id);
    kids.set(k, [...(kids.get(k) ?? []), r]);
  }
  const out: T[] = [];
  for (const r of rows) {
    if (isSecondPrefRow(r) && ids.has(String(r.parent_customer_id))) continue;
    out.push(r);
    for (const c of kids.get(String(r.id)) ?? []) out.push(c);
  }
  return out;
}

/**
 * 自動便（AIX（自動）の11時・17時）で単独に選ぶ行（純関数）: 第二希望の行を外す（竹内さん 12/27「第一希望で５件未満の場合のはAIX(自動）のうごき」KB 2f6fa4bb）。
 *   第二希望の行は、第一希望の回が5件未満の時だけ拡張が第一希望のすぐ後に回す（一覧・?id= の second_pref_child_id を見る）＝自動便が単独で積むと順番と5件の決まりが崩れる。
 *   物置の行・ほかの子の行は今まで通り（ここで外さない）。スイッチ（SECOND_PREF_CHILD）は呼ぶ側が見る
 */
export function withoutSecondPrefRows<T extends PrefRowLike>(rows: ReadonlyArray<T>): T[] {
  return rows.filter((r) => !isSecondPrefRow(r));
}
