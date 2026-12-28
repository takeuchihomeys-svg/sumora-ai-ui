import { serverSupabaseKey } from "@/app/lib/supabase-server-key";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { deriveSiteLines } from "@/app/lib/station-line-maps";
import { stationMapRowsToServe } from "@/app/lib/station-miss-learn";
import { stagedOn, loadSwitchStageCtx, enterSwitchStage } from "@/app/lib/switch-stage";
import { aliasStationCheckOf, stationMapBodyWithAliases, ALIAS_SERVE_MAX, SITE_STATION_ALIAS_TABLE, type AliasRow } from "@/app/lib/site-station-aliases";
import { stationKeyOf } from "@/app/lib/osaka-geo";

function getDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serverSupabaseKey()!,
  );
}

/**
 * 2026-12-28 作業員W2（台帳 #2022・竹内さんの決め d58ff188・統括役 12/28 14時台「今ある GET /api/station-map の返りに aliases（[{site, name, label, line}]）を足す形に」）:
 *   サイトの駅の札の読み替えの表（site_station_aliases）の今の行を読む。表がまだ無い・読めない時は null（返りは今のまま・駅の表の読みは止めない）
 */
async function readSiteAliases(db: ReturnType<typeof getDb>): Promise<AliasRow[] | null> {
  try {
    const { data, error } = await db
      .from(SITE_STATION_ALIAS_TABLE)
      .select("site, label, station, line, is_current")
      .eq("is_current", true)
      .order("site").order("label")
      .limit(ALIAS_SERVE_MAX); // 配る上限（500・1,000行の切れより小さい）
    return error ? null : ((data ?? []) as unknown as AliasRow[]);
  } catch {
    return null;
  }
}

// 2026-12-23 W2（竹内さん 12/23「拡張が押せへんかった駅…自己学習できる方法に」・KB 1c8fe0f8）:
//   今まで表の行を全部「学んだ駅」として配っていた。否定の控え（source=unknown 106行）・町（town:）・誤字（typo:）・駅でない語（not_station）まで配ると、
//   拡張の resolveStation が完全一致で駅にして押しに行く（本番の表で確かめた: 特に決めてません・入居時期・急ぎ・ら1・柏里・堀江…が駅になる）。
//   スイッチ STATION_MAP_SERVE_STATIONS_ONLY（段で読む・既定 off＝今まで通り全部）が on の時だけ外す（app/lib/station-miss-learn.ts stationMapRowsToServe）
export async function GET() {
  const db = getDb();
  // 2026-12-23 統括役（W1 の見つけ）: 入れ物の外の stagedOn は、その実体が5分以内に表を読んでいた時だけ表の all が効く（冷えた実体・間の空いた実体は env だけ＝off）。
  //   拡張は開いた時にしかこの口を呼ばないので、表で all にしても大半の回で off のままになる。駅の表の読みと並べて段の表を読み、入れ物に入ってから段を読む（待ちは増えない）
  const [ctx, { data, error }, aliasRows] = await Promise.all([
    loadSwitchStageCtx(null),
    db
      .from("station_map")
      .select("token, ward, realpro_lines, itandi_lines, reins_line, confidence, source, priority")
      .order("created_at", { ascending: false }),
    readSiteAliases(db),
  ]);
  enterSwitchStage(ctx);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const served = stationMapRowsToServe(data ?? [], stagedOn("STATION_MAP_SERVE_STATIONS_ONLY"));
  // 2026-12-28 W2（#2022）: 読み替えの表の行を aliases に足す（表が無い・空・読めない時は今の返りのまま）。
  //   STATION_MAP_SERVE_STATIONS_ONLY の守りは aliases にも同じく当てる（駅が駅の表の名でない行・学びの表で駅でない印の行・札が場所でない言葉の行を配らない）。
  //   同じ段を入れ物の中でもう1回読む（会話 id なし・同じ表＝同じ値）
  const stationsOnly = stagedOn("STATION_MAP_SERVE_STATIONS_ONLY");
  return NextResponse.json(stationMapBodyWithAliases(served, aliasRows, { stationsOnly, isStation: aliasStationCheckOf(data ?? [], stationKeyOf) }));
}

// POST /api/station-map {token, ward?, realpro_lines?} → 「駅として登録」（従業員の手直し）
// 2026-09-24 竹内「従業員が手直ししたところは学習されているのか」: 今まで駅の手動正解 API が無く、
//   「✗ 間違い」は市区名（地名）しか受け付けなかった。手直しは priority 100 で、拡張の仕分けはハードコードより先にこれを見る。
export async function POST(req: Request) {
  let token = "";
  let ward: string | null = null;
  let realproLines: string[] = [];
  try {
    const body = await req.json() as { token?: string; ward?: string | null; realpro_lines?: string[] };
    token = String(body.token ?? "").trim();
    ward = body.ward ? String(body.ward).trim() : null;
    realproLines = Array.isArray(body.realpro_lines) ? body.realpro_lines.map((s) => String(s).trim()).filter(Boolean) : [];
    if (!token || token.length > 40) throw new Error("bad");
  } catch {
    return NextResponse.json({ error: "token required" }, { status: 400 });
  }
  const db = getDb();
  const { data: prev } = await db.from("station_map").select("realpro_lines, itandi_lines, reins_line, ward").eq("token", token).maybeSingle();
  const p = prev as { realpro_lines?: string[] | null; itandi_lines?: string[] | null; reins_line?: string | null; ward?: string | null } | null;
  const finalRealpro = realproLines.length ? realproLines : (Array.isArray(p?.realpro_lines) ? p!.realpro_lines! : []);
  // 2026-11-10: 今まではリアプロの列だけ直し、ITANDI・REINS は古いまま残っていた。
  //   同じ対応表（popup-maps.js の写し app/lib/station-line-maps.ts）で作り直す。変換できない路線がある列は前の値を残して返す
  const site = deriveSiteLines(finalRealpro, p, realproLines.length > 0);
  const { error } = await db.from("station_map").upsert(
    {
      token,
      ward: ward ?? p?.ward ?? null,
      realpro_lines: finalRealpro,
      itandi_lines: site.itandi_lines,
      reins_line: site.reins_line,
      confidence: 100, source: "manual", priority: 100,
    },
    { onConflict: "token" },
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // 駅として正解が入ったので、地名側の学習とブロックは外す
  await Promise.all([
    db.from("region_map").delete().eq("token", token),
    db.from("token_block").delete().eq("token", token),
  ]);
  const unmapped = Array.from(new Set([...site.unmapped_itandi, ...site.unmapped_reins]));
  return NextResponse.json({
    ok: true, token,
    site_lines: { itandi: site.itandi, reins: site.reins, unmapped_itandi: site.unmapped_itandi, unmapped_reins: site.unmapped_reins },
    ...(unmapped.length ? { warning: `対応表に無い路線のため前の値を残しました: ${unmapped.join("・")}` } : {}),
  });
}

// DELETE /api/station-map?token=XXX → 間違いエントリを削除し、token_blockで再学習を永久ブロック
export async function DELETE(req: Request) {
  const { searchParams } = new URL(req.url);
  const token = searchParams.get("token");
  if (!token) return NextResponse.json({ error: "token required" }, { status: 400 });

  const db = getDb();
  const { error } = await db.from("station_map").delete().eq("token", token);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // 誤学習防止: token_block に登録して AI による再解決を永久にブロック
  await db.from("token_block").upsert(
    { token, type: "station", blocked_at: new Date().toISOString() },
    { onConflict: "token" },
  );

  return NextResponse.json({ ok: true, deleted: token });
}
