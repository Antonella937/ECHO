-- Additive, track-owned analysis cache; removed when the track is deleted.
ALTER TABLE public.echo_music_library ADD COLUMN IF NOT EXISTS audio_analysis jsonb;
