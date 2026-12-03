-- A score in the demo catalog is published through its own permissions: the World group may read it. Before, the
-- Demo tag alone made a score readable, so existing demo scores get the World read grant they now need.
INSERT INTO entity_groups (entity_type, entity_id, group_id, writable)
    SELECT 'score', st.score_id, X'000000000000000000000202', 0
    FROM score_tags st
    WHERE st.tag_id = X'00000000000000000000000c'
ON DUPLICATE KEY UPDATE writable = 0;
