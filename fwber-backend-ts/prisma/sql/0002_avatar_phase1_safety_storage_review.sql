-- Avatar Pipeline Phase 1 (additive): safety verdict/detail, mirrored-output
-- checksum, and the Stage 7 review record on avatar_generation_jobs.
-- Job `status` is a VarChar by design (Phase 0), so the Phase 1 states
-- (safety_pending / safety_blocked / safety_review / awaiting_review /
-- approved / rejected_by_user / avatar_set) need no migration.
ALTER TABLE `avatar_generation_jobs`
  ADD COLUMN `safety_verdict` VARCHAR(32) NULL,
  ADD COLUMN `safety_detail` JSON NULL,
  ADD COLUMN `output_sha256` VARCHAR(64) NULL,
  ADD COLUMN `review_decision` VARCHAR(32) NULL,
  ADD COLUMN `reviewed_at` TIMESTAMP NULL,
  ADD COLUMN `token_charge_id` BIGINT UNSIGNED NULL;
