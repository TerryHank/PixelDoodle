-- Optional migration after first MySQL schema initialization. Apply once.
CREATE INDEX pd_order_deadline_idx ON pd_order(stage,deadline);
CREATE INDEX pd_order_store_created_idx ON pd_order(store_id,created);
CREATE INDEX pd_order_store_usage_idx ON pd_order(store_id,started,ended);
CREATE INDEX pd_device_store_idx ON pd_device(store_id,authority);
CREATE INDEX pd_job_due_idx ON pd_job(done,due);
CREATE INDEX pd_ledger_store_at_idx ON pd_ledger(store_id,at_ms);
CREATE INDEX pd_event_object_idx ON pd_event(store_id,object_id,id);
CREATE INDEX pd_command_device_rev_idx ON pd_command(device_id,revision);
CREATE INDEX pd_alert_scope_idx ON pd_alert(store_id,resolved,created);
CREATE INDEX pd_art_backup_idx ON pd_art(synced,created);
CREATE INDEX pd_telemetry_pending_idx ON pd_telemetry(archived,id);
