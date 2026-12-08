-- station_map のコードの表との食い違いの案（作業員D・2026-12-08）。まだ当てていない（統括役の OK の後）
-- 前の値は station-map-seed-drift-1208.plan.json の before。前の値が同じ時だけ当たる（where）・行は消さない
-- ① drift_fix:1208: コードの値に直す ② drift_hold:1208: 値は変えず印だけ（竹内さんの決め待ち・seed-maps の守りで上書きされない）
begin;
update station_map set realpro_lines='["大阪市高速軌道御堂筋線","阪急電鉄神戸線","阪急電鉄宝塚線"]'::jsonb, itandi_lines='["高速電気軌道第1号線(大阪メトロ御堂筋線)","阪急神戸本線","阪急宝塚本線"]'::jsonb, reins_line='大阪メトロ御堂筋線', source='drift_fix:1208' where token='中津' and realpro_lines='["大阪市高速軌道御堂筋線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["大阪市高速軌道谷町線","大阪モノレール本線"]'::jsonb, itandi_lines='["高速電気軌道第2号線(大阪メトロ谷町線)","大阪モノレール線"]'::jsonb, reins_line='大阪メトロ谷町線', source='drift_fix:1208' where token='大日' and realpro_lines='["大阪市高速軌道谷町線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["大阪市高速軌道長堀鶴見緑地線","大阪環状線","大阪市高速軌道中央線"]'::jsonb, itandi_lines='["高速電気軌道第7号線(大阪メトロ長堀鶴見緑地線)","大阪環状線","高速電気軌道第4号線(大阪メトロ中央線)"]'::jsonb, reins_line='大阪メトロ長堀鶴見線', source='drift_fix:1208' where token='森ノ宮' and realpro_lines='["大阪市高速軌道長堀鶴見緑地線","大阪環状線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["大阪環状線","東海道本線","おおさか東線"]'::jsonb, itandi_lines='["大阪環状線","JR東海道本線(京都～大阪)(JR京都線)","JR東海道本線(大阪～神戸)(JR神戸線(大阪～神戸))","おおさか東線"]'::jsonb, reins_line='大阪環状線', source='drift_fix:1208' where token='大阪' and realpro_lines='["大阪環状線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["大阪市高速軌道御堂筋線","東海道本線","おおさか東線"]'::jsonb, itandi_lines='["高速電気軌道第1号線(大阪メトロ御堂筋線)","JR東海道本線(京都～大阪)(JR京都線)","JR東海道本線(大阪～神戸)(JR神戸線(大阪～神戸))","おおさか東線"]'::jsonb, reins_line='東海道本線', source='drift_fix:1208' where token='新大阪' and realpro_lines='["東海道本線","おおさか東線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["東海道本線","阪急電鉄千里線"]'::jsonb, itandi_lines='["JR東海道本線(京都～大阪)(JR京都線)","JR東海道本線(大阪～神戸)(JR神戸線(大阪～神戸))","阪急千里線"]'::jsonb, reins_line='阪急千里線', source='drift_fix:1208' where token='吹田' and realpro_lines='["阪急電鉄千里線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["阪急電鉄京都線","大阪モノレール本線"]'::jsonb, itandi_lines='["阪急京都本線","大阪モノレール線"]'::jsonb, reins_line='阪急京都線', source='drift_fix:1208' where token='南茨木' and realpro_lines='["阪急電鉄京都線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["阪急電鉄千里線","阪急電鉄京都線"]'::jsonb, itandi_lines='["阪急千里線","阪急京都本線"]'::jsonb, reins_line='阪急千里線', source='drift_fix:1208' where token='淡路' and realpro_lines='["阪急電鉄千里線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["南海電鉄南海本線","南海電鉄高野線"]'::jsonb, itandi_lines='["南海本線","南海高野線"]'::jsonb, reins_line='南海本線', source='drift_fix:1208' where token='今宮戎' and realpro_lines='["南海電鉄南海本線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["南海電鉄南海本線","南海電鉄高野線"]'::jsonb, itandi_lines='["南海本線","南海高野線"]'::jsonb, reins_line='南海本線', source='drift_fix:1208' where token='岸里玉出' and realpro_lines='["大阪市高速軌道四つ橋線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set realpro_lines='["阪急電鉄宝塚線","能勢電鉄妙見線"]'::jsonb, itandi_lines='["阪急宝塚本線","能勢電鉄妙見線"]'::jsonb, reins_line='能勢電鉄', source='drift_fix:1208' where token='川西能勢口' and realpro_lines='["能勢電鉄妙見線"]'::jsonb and coalesce(source,'')='line_stations:1208';
update station_map set source='drift_hold:1208' where token='帝塚山' and realpro_lines='["近鉄南大阪線","南海電鉄高野線"]'::jsonb and coalesce(source,'')='hardcoded';
update station_map set source='drift_hold:1208' where token='岸里' and realpro_lines='["南海電鉄高野線","南海電鉄南海本線"]'::jsonb and coalesce(source,'')='hardcoded';
-- 竹内さんの答え（12/08 午後）で決まった分
-- ① 難波＝南海の難波（コードと拡張の分け方）・なんば＝地下鉄（確かな行に上げる）。お客様の「難波」は両方の token を入れる（desired-area-stations の STATION_TOGETHER）
update station_map set realpro_lines='["南海電鉄南海本線"]'::jsonb, itandi_lines='["南海本線"]'::jsonb, reins_line='南海本線', source='drift_fix:1208' where token='難波' and realpro_lines='["大阪市高速軌道御堂筋線","大阪市高速軌道四つ橋線"]'::jsonb and coalesce(source,'') in ('hardcoded','drift_hold:1208');
update station_map set confidence=90, source='drift_fix:1208' where token='なんば' and confidence=80 and coalesce(source,'')='resolve-area-nl' and realpro_lines='["大阪市高速軌道御堂筋線","大阪市高速軌道四つ橋線","大阪市高速軌道千日前線"]'::jsonb;
-- ② 同じ名前で場所の違う駅は別の駅: 桜井＝箕面（阪急箕面線）・橋本＝和歌山（南海高野線）の今の行のまま決めの印（奈良の近鉄 桜井・京都の京阪 橋本は行を足さない＝大阪の内覧の外）
update station_map set source='drift_fix:1208' where token='桜井' and realpro_lines='["阪急電鉄箕面線"]'::jsonb and coalesce(source,'') in ('hardcoded','drift_hold:1208');
update station_map set source='drift_fix:1208' where token='橋本' and realpro_lines='["南海電鉄高野線"]'::jsonb and coalesce(source,'') in ('hardcoded','drift_hold:1208');
-- ③ 塚口: 沿線の指定が無ければ阪急・JR の両方（線が分かる時に絞るのは拡張・ブレインの側）
update station_map set realpro_lines='["阪急電鉄神戸線","福知山線"]'::jsonb, itandi_lines='["阪急神戸本線","JR福知山線(新大阪～篠山口)(JR宝塚線)"]'::jsonb, source='drift_fix:1208' where token='塚口' and realpro_lines='["阪急電鉄神戸線"]'::jsonb and coalesce(source,'') in ('hardcoded','drift_hold:1208');
commit;
