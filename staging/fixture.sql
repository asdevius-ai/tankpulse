INSERT INTO players(account_id,nickname,added_at,rec_battles,rec_records,rec_single)
  VALUES (1,'SyntheticOne',1,4,2,1);
INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,arena_unique_id)
  VALUES (1,5,10,3,1,2,12,1,2,3,1,10,11,'api',NULL),(1,5,20,1,1,0,9,0,0,0,1,4,21,'mod','42');
INSERT INTO tank_snapshots VALUES (1,5,4,2,2,21,1,2,3,2,14);
INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail)
  VALUES ('42',1,20,21,'{}',x'0001ff');
INSERT INTO events(ts,account_id,kind) VALUES (1,1,'test');
INSERT INTO meta VALUES ('test','1');
