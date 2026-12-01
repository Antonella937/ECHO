ALTER TABLE echo_character_gallery DROP CONSTRAINT IF EXISTS echo_character_gallery_placement_check;
ALTER TABLE echo_character_gallery ADD CONSTRAINT echo_character_gallery_placement_check CHECK (placement IN ('both','feed','story','chat'));
