// app/lib/condition-tiers-newer.ts — 条件の段は「最新の希望の条件」で作る（フォームより後に LINE で変わった項目は列から・純関数）
//
// 2026-12-05 未明 作業員D（竹内さん 12/05 未明「最新の希望の条件に塗り替え・昔の条件は退役できているか」・統括役の頼み）:
//   buildConditionTiers はフォームがあるとエリア・間取り・家賃をフォームの字から作り、列（desired_area・floor_plan・rent_max 等）を見ない。
//   フォームの後にお客様が LINE で条件を変えると、列は condition-change-scope／condition-restore の道で新しくなるのに、段は古いフォームのまま。
//   数え（12/05 1時・120日）: フォームのあるお客様 132人のうち 64人（48%）が、フォームの10分より後にエリア・家賃・間取りの変更の履歴を持つ。
//   ただし履歴の書き手の多くは本当の変更ではない（書いた道 source_message_id の頭で数えた・同じ窓）:
//     エリア: path_c 18（うち足すだけ 17＝駅を足し続ける）・brain_bridge 17（足すだけ 11）・format 12（足すだけ 8）・condition_brain 9・書き手なし 36
//     お客様の発言の道 p4 4・scope 3・画面の手の直し screen_edit 9
// ■ 決め（統括役 12/05 未明「本当の変更だけで退役・足すだけは足した場所に・揺れは0の線」）
//   - 退役させるのは、書き手がお客様の発言（p4・scope・restore）か画面の手の直し（screen_edit・manual）で、値が本当に変わった時だけ。
//     それ以外の書き手（path_c・brain_bridge・condition_brain・format・書き手なし）は「書き込みの揺れ」＝見ない。
//   - エリアで、前の値の場所を全部残して足しただけ（足すだけ）の時は、フォームの字を残したまま「〜なども」で足した場所として足す（退役しない）。
//   - 列の方が新しく本当に変わった項目は、フォームの答えをその項目の列の字に替えて段を作る（フォームの字は退役・理由を残す）。
//   - 「やっぱり元の条件で」（condition-restore）で戻した時は戻した値が列に入っている＝その値。「今回だけ」は登録を変えない＝履歴が無い＝段も変えない。
//   フォームそのものからの登録（フォームの10分以内）は変更に数えない。スイッチ CONDITION_TIERS_NEWER_COLUMNS（既定 off・段階で読む）
export type HistoryRow = { changed_field: string; new_value: string | null; old_value?: string | null; created_at: string; source_message_id?: string | null };
export type NewerColumns = { desired_area?: string | null; floor_plan?: string | null; rent_max?: number | null; rent_min?: number | null };
export type FormKey = "area" | "floor_plan" | "rent";
export const NEWER_FIELDS: Readonly<Record<FormKey, readonly string[]>> = { area: ["desired_area"], floor_plan: ["floor_plan"], rent: ["rent_max", "rent_min"] };
/** フォームそのものからの登録を変更に数えない幅 */
export const FORM_SELF_WRITE_MS = 10 * 60_000;
/** 本当の変更として数える書き手（お客様の発言の道・画面の手の直し） */
//   「今回だけ」の書き戻し（scope:temp・condition-change-scope の temporary）は本当の変更ではない＝数えない（実物: 足した場所を今回だけで外した行）
export const TRUSTED_SOURCE_RE = /^(?:p4|scope(?!:temp)|restore|screen_edit|manual)(?::|$)/;
export type FormRetired = { key: FormKey; at: string };

const man = (yen: number) => `${Math.round(yen / 1000) / 10}万`;
/** 家賃の列を、readRent が読める字にする（下限と上限・上限だけ・下限だけ） */
export function rentTextOf(c: NewerColumns): string | null {
  const max = c.rent_max ?? null, min = c.rent_min ?? null;
  if (max != null && min != null && min > 0) return `${man(min)}〜${man(max)}`;
  if (max != null) return `${man(max)}以内`;
  if (min != null && min > 0) return `${man(min)}〜◯万`;
  return null;
}
/** エリアの字の場所の語（「・」「、」等で区切る） */
export const areaTokens = (s: string | null | undefined): string[] => String(s ?? "").normalize("NFKC").split(/[・、,，/／\s]+/).map((x) => x.trim()).filter(Boolean);
/**
 * 場所を比べる時の芯（「新神戸辺り」と「新神戸」は同じ場所・統括役 12/05 未明）: 辺り・あたり・周辺・付近・方面・近辺・エリア・駅の言い方の差を除く。
 *   かっこの中の添え書き（「忍ヶ丘駅周辺（車で30~40分圏内）」）も除く
 */
export const placeCore = (s: string): string => s.normalize("NFKC").replace(/[（(][^）)]*[）)]/g, "").replace(/(?:駅)?(?:辺り|あたり|周辺|付近|方面|近辺|エリア|近く)$/, "").replace(/駅$/, "").trim();
/** 足すだけ（前の値の場所を全部残し、新しい場所を足した）なら足した場所（新しい側の字のまま）。そうでなければ null */
export function appendedPlaces(oldV: string | null | undefined, newV: string | null | undefined): string[] | null {
  const o = areaTokens(oldV), n = areaTokens(newV);
  if (!o.length || !n.length) return null;
  const nc = n.map(placeCore), oc = o.map(placeCore);
  if (!oc.every((x) => nc.includes(x))) return null;
  return n.filter((_, k) => !oc.includes(nc[k]));
}
/** 本当に変わったか（前と後が同じ・空白の違いだけは変わっていない） */
const changed = (h: HistoryRow) => String(h.old_value ?? "").normalize("NFKC").replace(/\s+/g, "") !== String(h.new_value ?? "").normalize("NFKC").replace(/\s+/g, "");

/** 列の方が新しい項目でフォームの答えを替える。替えた項目は retired に・足すだけのエリアは added に */
export function newerColumnsOverForm(i: { form: Record<string, string> | null; formAt: string | null; columns: NewerColumns; history: readonly HistoryRow[] }): { form: Record<string, string> | null; retired: FormRetired[]; added: string[] } {
  if (!i.form || !i.formAt) return { form: i.form, retired: [], added: [] };
  const formMs = Date.parse(i.formAt);
  if (!Number.isFinite(formMs)) return { form: i.form, retired: [], added: [] };
  const out: Record<string, string> = { ...i.form };
  const retired: FormRetired[] = [];
  let added: string[] = [];
  for (const key of Object.keys(NEWER_FIELDS) as FormKey[]) {
    const rows = i.history
      .filter((h) => NEWER_FIELDS[key].includes(h.changed_field) && Date.parse(h.created_at) > formMs + FORM_SELF_WRITE_MS)
      .filter((h) => TRUSTED_SOURCE_RE.test(String(h.source_message_id ?? "")) && changed(h))
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    if (!rows.length) continue;
    if (key === "area") {
      // 足すだけの変更は足した場所として足す（フォームの字は残す）・1つでも本当に入れ替えた変更があれば退役
      const adds = rows.map((h) => appendedPlaces(h.old_value, h.new_value));
      if (adds.every((a) => a !== null)) {
        const have = areaTokens(out.area).map(placeCore);
        const extra = [...new Set(adds.flatMap((a) => a ?? []))].filter((x) => !have.includes(placeCore(x)));
        if (extra.length) { out.area = `${out.area ?? ""}${out.area ? "、" : ""}${extra.join("、")}なども`; added = extra; }
        continue;
      }
    }
    const last = rows[rows.length - 1];
    const text = key === "area" ? (i.columns.desired_area ?? null) : key === "floor_plan" ? (i.columns.floor_plan ?? null) : rentTextOf(i.columns);
    if (text && text.trim()) out[key] = text.trim(); else delete out[key];
    retired.push({ key, at: last.created_at });
  }
  return { form: out, retired, added };
}

const ITEM_OF: Readonly<Record<FormKey, string>> = { area: "area", floor_plan: "floor_plan", rent: "rent" };
const KEY_JA: Readonly<Record<FormKey, string>> = { area: "エリア", floor_plan: "間取り", rent: "家賃" };
const mdOf = (iso: string) => { const d = new Date(Date.parse(iso) + 9 * 3600_000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
/** 退役させた項目の部品の理由に「〇〇は M/D の LINE で変更（フォームの字は退役）」を足す */
export function annotateRetired<P extends { item: string; why: string }>(parts: readonly P[], retired: readonly FormRetired[]): P[] {
  if (!retired.length) return [...parts];
  return parts.map((p) => {
    const r = retired.find((x) => ITEM_OF[x.key] === p.item);
    return r ? { ...p, why: `${p.why}（${KEY_JA[r.key]}は ${mdOf(r.at)} の LINE で変更・フォームの字は退役）` } : p;
  });
}
