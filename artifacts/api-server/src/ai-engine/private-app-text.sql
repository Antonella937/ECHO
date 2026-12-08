-- Apply explicitly in the private backend database before enabling the bridge.
-- No conversation contents, credentials or provider output are stored here.
CREATE TABLE IF NOT EXISTS echo_private_app_text_receipts (
 owner_id text NOT NULL,
 universe_id text NOT NULL,
 request_id text NOT NULL,
 profile_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,request_id)
);
CREATE INDEX IF NOT EXISTS echo_private_app_text_receipts_budget_idx
 ON echo_private_app_text_receipts(owner_id,universe_id,created_at);
REVOKE ALL ON TABLE echo_private_app_text_receipts FROM PUBLIC;
