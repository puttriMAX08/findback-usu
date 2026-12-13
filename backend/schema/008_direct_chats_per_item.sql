BEGIN;

ALTER TABLE direct_chats
  DROP CONSTRAINT IF EXISTS direct_chats_participant_a_participant_b_key;

CREATE UNIQUE INDEX IF NOT EXISTS direct_chats_participants_item_uidx
  ON direct_chats (participant_a, participant_b, item_id)
  WHERE item_id IS NOT NULL;

COMMIT;
