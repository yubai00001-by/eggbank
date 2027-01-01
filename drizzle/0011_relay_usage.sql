CREATE TABLE relay_daily (day INTEGER NOT NULL, scope TEXT NOT NULL, used INTEGER NOT NULL CHECK(used>=0), PRIMARY KEY(day,scope));
--> statement-breakpoint
INSERT INTO relay_daily(day,scope,used)
SELECT ((started+28800000)/86400000)*86400000-28800000, scope.value, count(*)
FROM relay_calls, json_each(json_array('site','channel:'||channel,'asset:'||asset)) scope
WHERE state!='refund' GROUP BY 1,2;
--> statement-breakpoint
CREATE TRIGGER relay_reserve AFTER INSERT ON relay_calls WHEN NEW.state!='refund' BEGIN
  INSERT INTO relay_daily(day,scope,used)
  SELECT ((NEW.started+28800000)/86400000)*86400000-28800000,value,1
  FROM json_each(json_array('site','channel:'||NEW.channel,'asset:'||NEW.asset)) WHERE true
  ON CONFLICT(day,scope) DO UPDATE SET used=used+1;
END;
--> statement-breakpoint
CREATE TRIGGER relay_refund AFTER UPDATE OF state ON relay_calls WHEN OLD.state!='refund' AND NEW.state='refund' BEGIN
  UPDATE relay_daily SET used=used-1 WHERE day=((NEW.started+28800000)/86400000)*86400000-28800000
  AND scope IN ('site','channel:'||NEW.channel,'asset:'||NEW.asset);
END;
--> statement-breakpoint
CREATE INDEX relay_pending ON relay_calls(channel,state,started);
--> statement-breakpoint
CREATE INDEX relay_grants_page ON relay_grants(channel,expires,asset);
