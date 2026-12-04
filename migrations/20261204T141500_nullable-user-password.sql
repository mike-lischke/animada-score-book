-- An account an administrator creates has no password yet: the link in its invitation mail asks the person to choose
-- one. Until then the account carries no hash at all, so the column has to allow that.
ALTER TABLE users MODIFY password_hash VARCHAR(512) NULL;
