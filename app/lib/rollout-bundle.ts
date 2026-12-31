// app/lib/rollout-bundle.ts — 束（いっしょに試したスイッチの組）の振り分けの鍵（2026-12-26 作業員W2・台帳 #1640 ②・竹内さんの決め 7baf1335＝答え a1b6d7a5「まとめて上げる」）
//
// 束で上げたスイッチは、同じ会話で全部 on になるように、振り分け（rollout.ts の bucketOf(会話, 鍵)）の鍵を束の名にする。
//   今は鍵が名前（"名前:会話"）なので、束の中のスイッチを別々に pct:10 にすると、同じ会話で全部 on になるのは 0.1×0.1… でほぼ起きない
//   （試験で試した形＝全部 on が本番に出ない）。鍵を束の名にそろえると、同じ段の名は同じ会話の組で on になり、段が違っても 1割 ⊂ 5割 の入れ子になる。
// 束の名＝中のスイッチの名を並べた指紋（順と重なりに依らない・同じ組み合わせはいつも同じ名）。1本だけ・空は束ではない（鍵は名前のまま）。
// 純関数だけ（表もファイルも env も読まない）。画面の段の口（client-stages → rollout.ts）からも読まれうる＝import は switch-fingerprint だけ
//   （switch-stage・node: を入れない・12/18 のビルド落ちの型・統括役 12/26 21時台）。
// まだどこにもつないでいない: 段の表に振り分けの名を書く列（確認事項 333879a3・案A）の答えの後に、rollout.ts の stageOn がこの鍵で bucketOf を呼ぶ。
import { fnv1a } from "./switch-fingerprint";

export const BUNDLE_KEY_PREFIX = "BUNDLE_";
/** スイッチの名・束の名の形（大文字・数字・_）。形の違う鍵は使わない＝読めない鍵で本番の振り分けを壊さない */
const KEY_RE = /^[A-Z][A-Z0-9_]{1,79}$/;

/** 束の中の名（純）: 形の合う名だけ・重なりを除いて並べる */
export function bundleMembersOf(names: ReadonlyArray<string | null | undefined>): string[] {
  return [...new Set(names.map((n) => String(n ?? "").trim()).filter((n) => KEY_RE.test(n) && !n.startsWith(BUNDLE_KEY_PREFIX)))].sort();
}

/** 束の名（純）: BUNDLE_<本数>_<指紋8字>。2本以上でないと束でない＝null */
export function bundleKeyOf(names: ReadonlyArray<string | null | undefined>): string | null {
  const xs = bundleMembersOf(names);
  if (xs.length < 2) return null;
  return `${BUNDLE_KEY_PREFIX}${xs.length}_${fnv1a(xs.join(",")).toUpperCase()}`;
}

/** 振り分けの鍵に使える文字か（名前の形か束の名の形） */
export function validBucketKey(k: string | null | undefined): boolean {
  return KEY_RE.test(String(k ?? "").trim());
}

/** 振り分けの鍵（純）: 表の行に束の名があれば束の名・無い／形が違えば名前のまま（今の振り分けと同じ） */
export function bucketKeyOf(name: string, bucket?: string | null): string {
  const b = String(bucket ?? "").trim();
  return b && KEY_RE.test(b) ? b : name;
}
