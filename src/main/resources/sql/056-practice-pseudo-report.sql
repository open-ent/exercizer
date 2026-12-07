-- Signalement d'un pseudo depuis le classement d'un exercice du site public (sql/054-055) : par un usager
-- connecté, une fois par pseudo tant que le signalement n'est pas traité. Les modérateurs du catalogue
-- voient les pseudos signalés (nombre, motifs, jamais l'auteur du signalement) et les retirent ou
-- ignorent le signalement ; l'un ou l'autre marque les signalements traités (`handled`).
CREATE TABLE exercizer.practice_pseudo_report (
	id BIGSERIAL PRIMARY KEY,
	pseudo VARCHAR(20) NOT NULL,
	reporter_id VARCHAR(36) NOT NULL,
	reason VARCHAR(20) NOT NULL CHECK (reason IN ('rude', 'identity', 'impersonation', 'other')),
	created TIMESTAMP NOT NULL DEFAULT NOW(),
	handled BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX practice_pseudo_report_once_idx ON exercizer.practice_pseudo_report (reporter_id, lower(pseudo)) WHERE NOT handled;
CREATE INDEX practice_pseudo_report_open_idx ON exercizer.practice_pseudo_report (lower(pseudo)) WHERE NOT handled;
CREATE INDEX practice_pseudo_report_reporter_idx ON exercizer.practice_pseudo_report (reporter_id, created DESC);

-- Le journal de modération garde aussi les signalements ignorés.
ALTER TABLE exercizer.practice_pseudo_moderation DROP CONSTRAINT practice_pseudo_moderation_action_check;
ALTER TABLE exercizer.practice_pseudo_moderation ADD CONSTRAINT practice_pseudo_moderation_action_check
	CHECK (action IN ('remove', 'ban', 'unban', 'dismiss'));
