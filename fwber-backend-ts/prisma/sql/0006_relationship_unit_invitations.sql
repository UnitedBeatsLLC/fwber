-- 0006_relationship_unit_invitations.sql
-- Multi-party Stage 1 (design §3.2): relationship_unit_invitations +
-- relationship_unit_invitation_decisions — the formation-consent plane.
-- An invitation resolves accepted only on invitee acceptance AND an accept
-- decision from every standing member; any single decline resolves it and
-- the row is then DELETED by the service (decline = delete, the
-- relationship_links precedent) — no declined state is ever surfaced.
-- Apply BEFORE the backend restart that ships the implementation.

-- CreateTable
CREATE TABLE `relationship_unit_invitations` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `unit_id` BIGINT UNSIGNED NOT NULL,
    `invitee_user_id` BIGINT UNSIGNED NOT NULL,
    `invited_by_user_id` BIGINT UNSIGNED NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'pending',
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `expires_at` TIMESTAMP(0) NULL,
    `resolved_at` TIMESTAMP(0) NULL,

    INDEX `relationship_unit_invitations_unit_id_index`(`unit_id`),
    INDEX `relationship_unit_invitations_invitee_index`(`invitee_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `relationship_unit_invitation_decisions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `invitation_id` BIGINT UNSIGNED NOT NULL,
    `member_user_id` BIGINT UNSIGNED NOT NULL,
    `decision` VARCHAR(16) NOT NULL,
    `decided_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `relationship_unit_invitation_decisions_invitation_index`(`invitation_id`),
    UNIQUE INDEX `relationship_unit_invitation_decisions_inv_member_unique`(`invitation_id`, `member_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `relationship_unit_invitations` ADD CONSTRAINT `relationship_unit_invitations_unit_id_foreign` FOREIGN KEY (`unit_id`) REFERENCES `relationship_units`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `relationship_unit_invitations` ADD CONSTRAINT `relationship_unit_invitations_invitee_foreign` FOREIGN KEY (`invitee_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `relationship_unit_invitations` ADD CONSTRAINT `relationship_unit_invitations_invited_by_foreign` FOREIGN KEY (`invited_by_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `relationship_unit_invitation_decisions` ADD CONSTRAINT `relationship_unit_invitation_decisions_invitation_foreign` FOREIGN KEY (`invitation_id`) REFERENCES `relationship_unit_invitations`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `relationship_unit_invitation_decisions` ADD CONSTRAINT `relationship_unit_invitation_decisions_member_foreign` FOREIGN KEY (`member_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
