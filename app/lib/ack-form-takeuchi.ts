// app/lib/ack-form-takeuchi.ts — 了承・お礼だけへの返事の長さ・形を竹内さんの実送信にそろえる（2026-10-13・棚卸しの表4）
//
// 旧（6/06〜9/23）: 「承認・了解→2行」「短い確認文のみ（2行以内）」「ピックアップ出来次第お送りの再宣言も書かない」
//   （generate-reply の長さの目安・pickupPromiseAckNote・line-reply-prompts のパターンY・確認済み返信ルール）
// 竹内さんの手打ち（scripts/audit-draft-vs-takeuchi.ts --samples-ack・60日）: お客様が受けだけの番 87 → 竹内さんの返事の行数 中央値3・3行以上 50（57%）。
//   下書き2行以内で竹内さん3行以上 14（うち次の一手の1文の抜け 5: 0be1e758「ご条件に合ったお部屋ピックアップ出来次第お送りさせて頂きます！！」・
//   1147c95a／d522f6d5「〜募集に出次第お送りさせて頂きます！！」・a1d650d5「お気に召されたお部屋ご内覧、お申込させて頂きます！！」）。
//   形＝「はい😊！！」＋（まだ果たしていない約束の待ちの形の1文 か「気になる点出てきましたら何時でもお気軽にご連絡ください！！」）＋「何卒よろしくお願い致します！！」
//   ＝竹内さんの決定 3696fe20（10/08）「了承だけは3行」と同じ。
// 既定 off（試しで悪くなった・下の ackFormTakeuchiEnabled）。ACK_FORM_TAKEUCHI=on で新しい文
// テスト: app/lib/__tests__/ack-form-takeuchi.test.ts

type Env = Record<string, string | undefined>;
export function ackFormTakeuchiEnabled(env: Env = (typeof process !== "undefined" ? process.env : {}) as Env): boolean {
  // ⚠ 既定 off（入れない）: YUMA4/5 の試し（DeepSeek・受けだけの番 13番×2回・ブレインを今の番の判断に）で、これを on にすると
  //   竹内さんとの近さ 0.71→0.59・言い直し一致 73→65%・次の一手一致 81→65%（「3行」に合わせて頼まれていない中身＝申込の押し・内覧の楽しみ を真ん中に作った）。
  //   竹内さんの真ん中の1文（まだ果たしていない約束の待ちの形）は区切り1（repeat-brain-align）で出るようになった＝ここは案のまま。on で試せる
  return (env.ACK_FORM_TAKEUCHI ?? "").trim().toLowerCase() === "on";
}

/**
 * 2026-12-04 作業員D（竹内さんの答え 12/04 夜「了承だけへの返しの開口はどちらでもよい」）: 型の文が「はい😊！！」に決め打ちしている所を、
 *   「はい😊！！」か「はい！！」のどちらでもよい形に緩める（手本の近さに任せる）。竹内さんの手打ち: 10/08まで「はい😊！！」33%・「はい！！」16%（43通）
 *   → 10/09〜「はい😊！！」13%・「はい！！」38%（16通）。スイッチ ACK_OPENER_EITHER（既定 off）
 */
export function ackOpenerEitherOn(env: Env = (typeof process !== "undefined" ? process.env : {}) as Env): boolean {
  // 2026-12-05 束の直し（作業員L 2代目・stage-coverage「新しいスイッチは段階で読む」）: 画面（writer-mark 経由）からも読まれる＝switch-stage を読まず、
  //   サーバーで置かれる globalThis.__switchStagedOn を使う（action-ledger と同じ形・node:async_hooks を画面に入れない）。off／on の答えは今と同じ
  const g = (globalThis as { __switchStagedOn?: (name: string, env: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  const name = "ACK_OPENER_EITHER";
  return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on";
}
export function relaxAckOpener(text: string, env?: Env): string {
  if (!ackOpenerEitherOn(env) || !text) return text;
  return text.replace(/「はい😊！！([^」]*)」/g, (_m, rest: string) => rest ? `「はい😊！！${rest}」（開口は「はい！！」でもよい）` : "「はい😊！！」か「はい！！」（どちらでもよい・手本の近さで）");
}

/** generate-reply の長さの目安の「承認・了解」の部分 */
export function ackLengthGuide(env?: Env): string {
  return ackFormTakeuchiEnabled(env)
    ? "承認・了解→3行が中心（竹内さんの了承だけへの返事: 中央値3行・3行以上57%＝「はい😊！！」＋まだ果たしていない約束の待ちの形の1文か「気になる点出てきましたら何時でもお気軽にご連絡ください！！」＋「何卒よろしくお願い致します！！」）"
    : "承認・了解→2行";
}

/** パターンY（ピックアップの約束の後の感謝・承諾）の「やること」の行 */
export function patternYDoLine(env?: Env): string {
  return ackFormTakeuchiEnabled(env)
    ? "→ やること：短い確認文のみ（2〜3行・挨拶なし。竹内さんの形＝「はい😊！！」＋待ちの形の1文＋何卒。前の約束がもう待ちの形なら「はい😊！！」＋何卒）"
    : "→ やること：短い確認文のみ（2行以内・挨拶なし）";
}

/** 確認済み返信ルールのピックアップの約束の後の行 */
export function curatedPickupAckRule(env?: Env): string {
  return ackFormTakeuchiEnabled(env)
    ? "・スタッフが直前の返信で既に「ピックアップしてお送りします」と約束済みで、お客様が「ありがとうございます」「よろしくお願いします」等の感謝・承諾のみ返した場合は、同じピックアップ宣言（言い切り）・条件列挙・「初期費用も最大限割引」文を繰り返さない。竹内さんの形は「はい😊！！」＋待ちの形の1文「ピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！」（前の約束が言い切りの時 8/10）。前の約束がもう待ちの形（〜出来次第）なら「はい😊！！」＋何卒だけ（待ちの形の3回目は書かない）。感謝・承諾への返しのため「かしこまりました」は使わない"
    : "・スタッフが直前の返信で既に「ピックアップしてお送りします」と約束済みで、お客様が「ありがとうございます」「よろしくお願いします」等の感謝・承諾のみ返した場合は、同じピックアップ宣言・条件列挙・「初期費用も最大限割引」文を絶対に繰り返さない。「はい😊！！何卒よろしくお願い致します😌！！」程度の短い確認文（2行以内）のみ返す（「ピックアップ出来次第お送りします」の再宣言も書かない＝実送信では再宣言5%・受けだけの短い文か返信なしが主流。感謝・承諾への返しのため「かしこまりました」は使わない）";
}

/**
 * 返信生成のナレッジの見出し（棚卸しの表5）。旧「🔴 AIが過去に間違えたパターン（最優先・必ず守る）」「⚠️ 絶対ルール」は、
 * 指示の優先順位（本質【🧭】＞場面＞…＞学習ルール＝形）と逆の言葉（差分学習 9,563回/150会話・絶対ルール 1,772回）。
 * 中身は変えず、見出しを順位に合う言葉にする。安全の線（嘘・個人情報・空き/退去日の断言・送ってはいけない物）は「必ず守る」のまま。戻す KNOWLEDGE_HEADING_FORM=off
 */
/** 安全の線（本質の注記 turn-contract と同じ並び＋DB の重要度8〜9の principle の中身）。本質がある番でもこの中身のナレッジは「必ず守る」 */
export const KNOWLEDGE_SAFETY_LINE = "嘘・個人情報・金額（見積の数字を本文に書かない）・空き/退去日の断言・内覧の確定・審査の結果/期間の断言・キャンセル料を独自に案内しない・送ってはいけない物・虚偽への加担";
/**
 * 2026-10-13 棚卸しの表 8（作る人）: 返信生成の他の経路（AIX の文の生成 aix-template-generate・返信の候補 generate-reply-patterns・スタッフの文の手直し enhance-reply）も
 *   同じ見出しにそろえる。中身の上に立つ物（anchor）はその経路のプロンプトに実際にある物を書く（無い【🧭 この番の本質】を指さない）:
 *   aix-template-generate＝AIX の入力（構造化データ）とブレインの判断／generate-reply-patterns＝お客様の今の発言と会話の事実／enhance-reply＝スタッフが書いた本文の中身。
 *   anchor が無い時（既定）は返信生成と同じ【🧭 この番の本質】で、hasBrainContract の時だけ新しい見出し。戻す KNOWLEDGE_HEADING_FORM=off（全経路）
 */
export function knowledgeHeading(kind: "diff" | "critical", env?: Env, hasBrainContract = false, anchor?: string): string {
  const e = env ?? ((typeof process !== "undefined" ? process.env : {}) as Env);
  // 2026-10-13 レビュー: 本質（ブレインの turn_contract）が無い番は旧の見出しのまま（参照先の【🧭 この番の本質】がその番に無い・principle を形に下げない）
  const on = (hasBrainContract || !!anchor) && (e.KNOWLEDGE_HEADING_FORM ?? "").trim().toLowerCase() !== "off";
  const top = anchor ?? "【🧭 この番の本質】";
  if (kind === "diff") return on ? `【🔴 AIが過去に間違えたパターン（学習ルール＝書き方の形・中身は${top}が上・安全の線＝${KNOWLEDGE_SAFETY_LINE} は必ず守る）】` : "【🔴 AIが過去に間違えたパターン（最優先・必ず守る）】";
  return on ? `【⚠️ 確認済みの決まり（安全の線＝${KNOWLEDGE_SAFETY_LINE} は必ず守る／それ以外は形・中身は${top}が上）】` : "【⚠️ 絶対ルール】";
}

/**
 * 本質の「返事の要らない番（close_only）」の形。旧「受けの一言＋締めだけ（はい😊！！⏎何卒）」は2行の例だけで、
 * 竹内さんの決定 3696fe20「了承だけは『はい😊！！』＋（約束 or お気軽に）＋何卒」の真ん中の1文が無かった（下書き2行以内で竹内さん3行以上 14・次の一手の抜け 5）。
 */
export function closeOnlyShape(env?: Env, viewingClose?: string | null): string {
  // 2026-12-13 作業員W1（VIEWING_ACK_DATE_CLOSE・既定 off・竹内さんの決め b9c483c5）: 決まった内覧がこれからの番だけ、締めを日付つき（viewing-ack-date-close.viewingAckDateCloseOf）に。
  //   旧の形は日付の無い2行に固定で、ブレインに日付が届いていても下書きは「はい！！⏎何卒よろしくお願い致します！！」になっていた（36bb96d9 12/03・12/08、fff5b6a3 12/04・12/08）
  if (viewingClose) return relaxAckOpener(viewingAckCloseShape(viewingClose), env);
  return relaxAckOpener(closeOnlyShapeRaw(env), env);
}
/** 決まった内覧の了承の番の形（締めだけ差し替える） */
export function viewingAckCloseShape(close: string): string {
  return `受けの一言＋決まっている内覧の締め（竹内さんの決め b9c483c5「はい😊！！⏎${close}」・詳細・別物件・大きな営業の締めは足さない）`;
}
function closeOnlyShapeRaw(env?: Env): string {
  return ackFormTakeuchiEnabled(env)
    ? "受けの一言＋真ん中の1文＋締め（竹内さんの了承だけへの返事 中央値3行・決定 3696fe20: 「はい😊！！」⏎（まだ果たしていない約束の待ちの形の1文「〜出来次第お送りさせて頂きます！！」か「気になる点出てきましたら何時でもお気軽にご連絡ください！！」）⏎「何卒よろしくお願い致します！！」）"
    : "受けの一言＋締めだけ（竹内さんの形「はい😊！！⏎何卒よろしくお願い致します！！」・よろしくだけへの返し 62%・了承だけ 65% が何卒）";
}

/** pickupPromiseAckNote（本質が無い番の旧ノート）の長さの行 */
export function pickupAckLengthPhrase(env?: Env): string {
  return ackFormTakeuchiEnabled(env) ? "2〜3行・挨拶ルールに従う" : "2行以内・挨拶ルールに従う";
}
