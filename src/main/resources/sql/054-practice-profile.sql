-- Site public d'entraînement : le pseudo sous lequel un usager connecté paraît dans les classements des
-- exercices (meilleur score, puis meilleur temps). Sans pseudo, il y paraît anonyme : son nom n'est
-- JAMAIS montré sur le site public, ouvert à tous et fréquenté par des mineurs. Unique sans tenir
-- compte de la casse ; validé par le module (practice/Pseudonyms.java).
CREATE TABLE exercizer.practice_profile (
	user_id VARCHAR(36) PRIMARY KEY,
	pseudo VARCHAR(20) NOT NULL,
	modified TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX practice_profile_pseudo_idx ON exercizer.practice_profile (lower(pseudo));
-- Le classement d'un exercice lit les essais de ce sujet.
CREATE INDEX IF NOT EXISTS practice_attempt_subject_user_idx ON exercizer.practice_attempt (subject_id, user_id);
