-- Modération des pseudos du site public d'entraînement (classements, sql/054), par les modérateurs du
-- catalogue. Un pseudo retiré rend son auteur « Anonyme » ; il peut en outre être INTERDIT, pour ne plus
-- pouvoir être repris par personne. Le journal garde chaque décision ; son auteur en est prévenu à sa
-- prochaine visite de « Mes résultats » (`seen`).
CREATE TABLE exercizer.practice_banned_pseudo (
	-- Forme réduite (Pseudonyms.reduce : minuscules, sans accent ni séparateur) : « Lynx-7 » interdit
	-- aussi « lynx 7 ».
	reduced VARCHAR(40) PRIMARY KEY,
	pseudo VARCHAR(20) NOT NULL,
	banned_by VARCHAR(36) NOT NULL,
	banned_by_name VARCHAR(255),
	created TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE TABLE exercizer.practice_pseudo_moderation (
	id BIGSERIAL PRIMARY KEY,
	user_id VARCHAR(36) NOT NULL,
	pseudo VARCHAR(20) NOT NULL,
	-- remove : retiré ; ban : retiré et interdit ; unban : interdiction levée (sans auteur de pseudo).
	action VARCHAR(10) NOT NULL CHECK (action IN ('remove', 'ban', 'unban')),
	moderator_id VARCHAR(36) NOT NULL,
	moderator_name VARCHAR(255),
	created TIMESTAMP NOT NULL DEFAULT NOW(),
	seen BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX practice_pseudo_moderation_user_idx ON exercizer.practice_pseudo_moderation (user_id) WHERE NOT seen;
CREATE INDEX practice_pseudo_moderation_created_idx ON exercizer.practice_pseudo_moderation (created DESC);
