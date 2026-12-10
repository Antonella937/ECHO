-- Apply explicitly to the isolated ECHO pilot before enabling distributed presence.
BEGIN;
CREATE TABLE IF NOT EXISTS echo_texts_presence (
 owner_id text NOT NULL,
 universe_id text NOT NULL,
 actor_id text NOT NULL,
 thread_id text NOT NULL,
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(owner_id,universe_id,actor_id,thread_id)
);
CREATE INDEX IF NOT EXISTS echo_texts_presence_expiry ON echo_texts_presence(expires_at);
-- No message text, audio or character identities are sent over NOTIFY.
CREATE OR REPLACE FUNCTION echo_texts_changed() RETURNS trigger LANGUAGE plpgsql AS $echo_presence$
BEGIN
 IF TG_OP='DELETE' THEN
  PERFORM pg_notify('echo_texts_changed',json_build_array(OLD.owner_id,OLD.universe_id)::text);
 ELSE
  PERFORM pg_notify('echo_texts_changed',json_build_array(NEW.owner_id,NEW.universe_id)::text);
 END IF;
 RETURN NULL;
END;
$echo_presence$;
DROP TRIGGER IF EXISTS echo_texts_comms_changed ON echo_phone_comms;
CREATE TRIGGER echo_texts_comms_changed AFTER INSERT OR UPDATE OR DELETE ON echo_phone_comms FOR EACH ROW EXECUTE FUNCTION echo_texts_changed();
DROP TRIGGER IF EXISTS echo_texts_presence_changed ON echo_texts_presence;
CREATE TRIGGER echo_texts_presence_changed AFTER INSERT OR UPDATE OR DELETE ON echo_texts_presence FOR EACH ROW EXECUTE FUNCTION echo_texts_changed();
COMMIT;
