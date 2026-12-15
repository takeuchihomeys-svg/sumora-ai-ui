// 2026-12-15 作業員W2（台帳 #1085・AIX_EDIT_SIZE_MORNING 既定 off・記録だけ）
// 文はこちらの決まった文の形だけ（物件名は「〇〇マンション」に置き換え・お客様の文は使わない）。
// 実行: npx tsx app/lib/__tests__/aix-edit-size.test.ts
import { editSizeOf, pickGenFor, editRowOf, summarizeEditSize, aixEditSizeMorningLine, aixEditSizeMorningOn, pickerOf, type EditPress, type EditGen } from "../aix-edit-size";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };

// ── 段の線 ──
ok("same", editSizeOf({ same: true, sameCore: true, sim: 1 }) === "same");
ok("芯が同じ（表面だけ）は same", editSizeOf({ same: false, sameCore: true, sim: 1 }) === "same");
ok("0.95 は light", editSizeOf({ same: false, sameCore: false, sim: 0.95 }) === "light");
ok("0.7 は middle", editSizeOf({ same: false, sameCore: false, sim: 0.7 }) === "middle");
ok("0.3 は heavy", editSizeOf({ same: false, sameCore: false, sim: 0.3 }) === "heavy");

// ── 既定 off ──
ok("既定 off", aixEditSizeMorningOn({}) === false);
ok("=on で on", aixEditSizeMorningOn({ AIX_EDIT_SIZE_MORNING: "on" }) === true);

// ── 生成の選び方（audit-aix-text-vs-takeuchi の A の道と同じ） ──
const C = "aaaaaaaa-0000-0000-0000-000000000001";
const GEN_PS = "お世話になっております！\nご条件に近いお部屋を10件ピックアップ致しました！\n〇〇マンション\nご確認の程よろしくお願い致します！";
const SENT_PS = "お世話になっております！\nご条件に近いお部屋をピックアップ致しました！\n〇〇マンション\nお気に召されたお部屋ございましたら、ご都合よろしいお日にちにご案内させて頂きます！\nご確認の程よろしくお願い致します！";
const press = (o: Partial<EditPress> = {}): EditPress => ({ conversation_id: C, aix_type: "property_send", created_at: "2026-12-10T03:00:00Z", sent_at: null, generated_text: SENT_PS, was_edited: true, ...o });
const gen = (o: Partial<EditGen> = {}): EditGen => ({ conversation_id: C, action_type: "property_send", generated_text: GEN_PS, generated_at: "2026-12-10T02:50:00Z", conditions_snapshot: null, ...o });

ok("60分以内の生成を選ぶ", pickGenFor(press(), [gen()])?.generated_at === "2026-12-10T02:50:00Z");
ok("61分前は外す", pickGenFor(press(), [gen({ generated_at: "2026-12-10T01:58:00Z" })]) === null);
ok("押下の2分後は外す", pickGenFor(press(), [gen({ generated_at: "2026-12-10T03:02:00Z" })]) === null);
ok("aix-template-generate は外す", pickGenFor(press(), [gen({ conditions_snapshot: { source: "aix-template-generate" } })]) === null);
ok("別の会話・別のボタンは外す", pickGenFor(press(), [gen({ conversation_id: "x" }), gen({ action_type: "estimate" })]) === null);
ok("送った文なしは null", pickGenFor(press({ generated_text: "  " }), [gen()]) === null);
const far = gen({ generated_text: "全く別の文です。内覧の日程をお知らせ致します。", generated_at: "2026-12-10T02:59:00Z" });
ok("複数版は送った文に一番近い版", pickGenFor(press(), [far, gen()])?.generated_at === "2026-12-10T02:50:00Z");

// ── 組の行: property_send の「足した＋件数を消した」は中（書き直しではない）・was_edited は残す ──
const r1 = editRowOf(press(), gen());
ok("property_send の足しは middle か light", r1.size === "middle" || r1.size === "light", r1);
ok("足した型が付く", r1.types.includes("added"), r1.types);
ok("was_edited をそのまま持つ", r1.wasEdited === true);
// 1字だけ（！の数）
const r2 = editRowOf(press({ generated_text: GEN_PS.replace("ピックアップ致しました！", "ピックアップ致しました!!") }), gen());
ok("！の数だけは same", r2.size === "same", r2);
// 書き直し
const r3 = editRowOf(press({ generated_text: "承知致しました。明日の15時に現地でお待ちしております。" }), gen());
ok("別の文は heavy", r3.size === "heavy", r3);

// ── ピッカーの鍵 ──
ok("check_pattern が先", pickerOf(press({ check_pattern: "vacancy", app_sub_mode: "x" })) === "vacancy");
ok("見積の件数", pickerOf(press({ picker_choices: { estimate_count: "2" } })) === "est:2");
ok("無ければ空", pickerOf(press()) === "");

// ── まとめと朝の1行 ──
const rows = [r1, r1, r1, r2, r2, r3, r3, r3, r3, r3].map((r, i) => ({ ...r, key: i < 5 ? "property_send" : "viewing_confirm" }));
const s = summarizeEditSize(rows, 4);
ok("組 10", s.pairs === 10);
ok("was_edited 10（r2 も true）", s.wasEdited === 10, s);
ok("芯が同じか軽いのに was_edited は2以上", s.editedButSmall >= 2, s);
ok("ボタン2つ", s.groups.length === 2);
const vc = s.groups.find((g) => g.key === "viewing_confirm")!;
ok("viewing_confirm は書き直し5", vc.sizes.heavy === 5, vc);
const line = aixEditSizeMorningLine(s, { days: 14 });
ok("🔴（書き直し3割以上の組）", line.includes("🔴"), line);
ok("書き直しの多い組が先", line.indexOf("viewing_confirm") < line.indexOf("property_send"), line);
ok("お客様の文や本文を出さない（〇〇 を含まない）", !line.includes("〇〇") && !line.includes("お世話"), line);
ok("組0の行", aixEditSizeMorningLine(summarizeEditSize([], 3), { days: 14 }).includes("組 0（生成の記録なし 3）"));
const calm = aixEditSizeMorningLine(summarizeEditSize([r2, r2, r2, r2, r2]), { days: 14 });
ok("そのままだけは 🔴 なし", !calm.includes("🔴") && calm.includes("そのまま 100%"), calm);
const small = aixEditSizeMorningLine(summarizeEditSize([r3, r3]), { days: 14 });
ok("組が5未満のボタンは並べず 🔴 にしない", !small.includes("🔴") && !small.includes("｜"), small);

ok("書き手 all の札", aixEditSizeMorningLine(s, { days: 14, writer: "all" }).includes("スタッフ全員の送信"));
ok("型が無い組は（）を出さない", !aixEditSizeMorningLine(summarizeEditSize([r2, r2, r2, r2, r2]), { days: 14 }).includes("（）"));

console.log(`aix-edit-size: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
