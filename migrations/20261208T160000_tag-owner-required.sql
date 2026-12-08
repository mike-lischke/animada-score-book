-- Every tag belongs to an owner: a group or an account. The tags that formed the installation's shared vocabulary
-- carried no owner at all, which the model no longer holds, so they become tags of the Admins group - the group that
-- answered for them. A name the Admins already hold stays with their tag: the assignments move over and the ownerless
-- duplicate goes.
UPDATE IGNORE score_tags st
    JOIN tags duplicate ON duplicate.id = st.tag_id
        AND duplicate.owner_user_id IS NULL AND duplicate.owner_group_id IS NULL
    JOIN tags kept ON kept.name = duplicate.name AND kept.owner_group_id = X'000000000000000000000201'
    SET st.tag_id = kept.id;

DELETE st FROM score_tags st
    JOIN tags duplicate ON duplicate.id = st.tag_id
        AND duplicate.owner_user_id IS NULL AND duplicate.owner_group_id IS NULL
    JOIN tags kept ON kept.name = duplicate.name AND kept.owner_group_id = X'000000000000000000000201';

DELETE duplicate FROM tags duplicate
    JOIN tags kept ON kept.name = duplicate.name AND kept.owner_group_id = X'000000000000000000000201'
    WHERE duplicate.owner_user_id IS NULL AND duplicate.owner_group_id IS NULL;

UPDATE tags
    SET owner_group_id = X'000000000000000000000201', name_group_scope = 'AAAAAAAAAAAAAAIB'
    WHERE owner_user_id IS NULL AND owner_group_id IS NULL;
