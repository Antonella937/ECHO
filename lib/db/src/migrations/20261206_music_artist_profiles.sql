CREATE TABLE IF NOT EXISTS public.echo_music_artist_profiles (owner_id text NOT NULL, artist_key text NOT NULL, bio text NOT NULL DEFAULT '', logo_path text, PRIMARY KEY (owner_id,artist_key));
