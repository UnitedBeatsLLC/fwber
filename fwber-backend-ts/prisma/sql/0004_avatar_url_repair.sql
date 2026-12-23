-- 0004_avatar_url_repair.sql
-- F5 (validation fix train, 2026-12-23): the old filePathToUrl() reduced
-- stored paths to their basename, so avatar-pipeline images (which live in
-- uploads/avatars/) got profile avatar_url values pointing at
-- /uploads/<file> — a URL that serves the missing-upload placeholder
-- instead of the image. The helper is fixed in code; this repairs the
-- values already stored flattened. Idempotent: the NOT LIKE guard skips
-- rows that are already correct, so re-running is a no-op.
--
-- Apply in the deploy window BEFORE the backend restart (house rule).

UPDATE user_profiles
SET avatar_url = REPLACE(avatar_url, '/uploads/avatar-', '/uploads/avatars/avatar-')
WHERE avatar_url LIKE '%/uploads/avatar-%'
  AND avatar_url NOT LIKE '%/uploads/avatars/%';

-- Same flattening, for any photos.file_path stored as a full flattened URL:
-- restore the avatars/ relative form the readers expect.
UPDATE photos
SET file_path = CONCAT('avatars/', filename)
WHERE file_path LIKE 'http%/uploads/avatar-%'
  AND file_path NOT LIKE '%/uploads/avatars/%'
  AND filename LIKE 'avatar-%';
