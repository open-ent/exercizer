-- Suivi de la consommation des exercices : un journal d'usage, une ligne par action qui compte.
--
--   catalog_copy        un enseignant reprend un sujet du catalogue (subject_catalog_copy)
--   distribution        un enseignant distribue un sujet à des élèves (subject_scheduled)
--   copy_submitted      un élève rend sa copie, quel que soit le chemin : rendu, temps écoulé,
--                       rendu forcé par le pilotage, séquence (subject_copy.submitted_date)
--   practice_start      un exercice ouvert sur le site public (écrit par l'application, anonymes compris)
--   practice_completed  un exercice terminé sur le site public (practice_attempt pour un usager
--                       connecté ; écrit par l'application pour un visiteur anonyme)
--
-- Les quatre actions de l'ENT sont journalisées par des déclencheurs : aucun chemin d'écriture ne
-- peut les oublier. Chaque ligne est rattachée au sujet du catalogue d'ORIGINE (la copie qu'un
-- enseignant a reprise compte pour le sujet du catalogue et pour son pack), ce que la base ne savait
-- pas jusqu'ici : un sujet repris perdait tout lien avec le catalogue (subject.catalog_origin_id).
--
-- Établissements et profil de l'acteur : on ne les connaît pas en base. Une ligne arrive avec
-- profile NULL ; la tâche UsageResolver les lit dans l'annuaire par lots et les fige (on garde
-- les établissements du moment, comme subject_catalog_copy). Visiteur anonyme : profile 'anonymous'.
--
-- RGPD : ni adresse IP ni navigateur. user_id ne sert qu'à compter des usagers distincts ; il est
-- effacé au bout de 13 mois (UsageResolver), les compteurs restent.
--
-- Un déclencheur ne fait JAMAIS échouer l'action de l'usager : une erreur du journal est avalée
-- (WARNING dans les journaux de Postgres).

ALTER TABLE exercizer.subject ADD COLUMN IF NOT EXISTS catalog_origin_id BIGINT NULL;

CREATE TABLE exercizer.usage_event (
	id BIGSERIAL PRIMARY KEY,
	created TIMESTAMP NOT NULL DEFAULT NOW(),
	kind VARCHAR(24) NOT NULL CONSTRAINT usage_event_kind_check CHECK (kind IN
		('catalog_copy', 'distribution', 'copy_submitted', 'practice_start', 'practice_completed')),
	source VARCHAR(8) NOT NULL DEFAULT 'ent' CONSTRAINT usage_event_source_check CHECK (source IN ('ent', 'public')),
	-- Pas de clé étrangère : un sujet supprimé a quand même été utilisé.
	subject_id BIGINT NULL,
	origin_subject_id BIGINT NULL,
	pack_slug VARCHAR(128) NULL,
	-- La ligne source : subject_catalog_copy, subject_scheduled, subject_copy ou practice_attempt.
	ref_id BIGINT NULL,
	user_id VARCHAR(36) NULL,
	profile VARCHAR(16) NULL,
	structure_ids VARCHAR(64)[] NULL,
	-- Distribution : nombre d'élèves destinataires.
	quantity INTEGER NULL,
	-- Copie rendue, exercice terminé : score / barème, entre 0 et 1 (NULL tant que non corrigé).
	score_ratio DOUBLE PRECISION NULL,
	training BOOLEAN NOT NULL DEFAULT FALSE,
	-- Ligne reconstituée depuis l'historique, à la création du journal.
	backfilled BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX usage_event_created_idx ON exercizer.usage_event (created);
CREATE INDEX usage_event_origin_idx ON exercizer.usage_event (origin_subject_id, created);
CREATE INDEX usage_event_pack_idx ON exercizer.usage_event (pack_slug, created) WHERE pack_slug IS NOT NULL;
CREATE INDEX usage_event_structures_idx ON exercizer.usage_event USING GIN (structure_ids);
CREATE INDEX usage_event_ref_idx ON exercizer.usage_event (kind, ref_id);
CREATE INDEX usage_event_unresolved_idx ON exercizer.usage_event (id) WHERE profile IS NULL AND user_id IS NOT NULL;

-- Le dossier du pack dans l'identifiant global OEIP d'une ressource, comme Vignettes.pack (Java).
CREATE FUNCTION exercizer.usage_pack_slug(global_id VARCHAR) RETURNS VARCHAR IMMUTABLE AS $$
	SELECT substring(global_id FROM '^urn:oeip:[^:]+:resource:[^:]+:([a-z0-9-]+)\.')
$$ LANGUAGE sql;

-- Le sujet du catalogue d'origine d'un sujet (lui-même s'il n'en a pas) et son pack.
CREATE FUNCTION exercizer.usage_origin(p_subject BIGINT, OUT origin_id BIGINT, OUT pack_slug VARCHAR) STABLE AS $$
	SELECT o.id, exercizer.usage_pack_slug(o.pack_global_id)
	FROM exercizer.subject AS s
	JOIN exercizer.subject AS o ON o.id = COALESCE(s.catalog_origin_id, s.id)
	WHERE s.id = p_subject
$$ LANGUAGE sql;

CREATE FUNCTION exercizer.usage_ratio(score DOUBLE PRECISION, max_score DOUBLE PRECISION) RETURNS DOUBLE PRECISION IMMUTABLE AS $$
	SELECT CASE WHEN score IS NULL OR max_score IS NULL OR max_score <= 0 THEN NULL
		ELSE LEAST(GREATEST(score / max_score, 0), 1) END
$$ LANGUAGE sql;

-- ── Reprise d'un sujet du catalogue ─────────────────────────────────────────────────────────────
CREATE FUNCTION exercizer.usage_on_catalog_copy() RETURNS TRIGGER AS $$
BEGIN
	BEGIN
		UPDATE exercizer.subject SET catalog_origin_id = NEW.catalog_subject_id
			WHERE id = NEW.subject_id AND catalog_origin_id IS NULL;
		INSERT INTO exercizer.usage_event (created, kind, subject_id, origin_subject_id, pack_slug, ref_id, user_id, structure_ids)
		SELECT NEW.created, 'catalog_copy', NEW.subject_id, NEW.catalog_subject_id,
			exercizer.usage_pack_slug(c.pack_global_id), NEW.id, NEW.user_id, NEW.structure_ids
		FROM exercizer.subject AS c WHERE c.id = NEW.catalog_subject_id;
	EXCEPTION WHEN OTHERS THEN
		RAISE WARNING '[exercizer] usage_event catalog_copy %: %', NEW.id, SQLERRM;
	END;
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER usage_catalog_copy AFTER INSERT ON exercizer.subject_catalog_copy
	FOR EACH ROW EXECUTE PROCEDURE exercizer.usage_on_catalog_copy();

-- ── Distribution ────────────────────────────────────────────────────────────────────────────────
-- Différé à la fin de la transaction : les copies des élèves sont insérées APRÈS la distribution,
-- dans la même transaction ; on les compte une fois toutes là.
CREATE FUNCTION exercizer.usage_on_distribution() RETURNS TRIGGER AS $$
BEGIN
	BEGIN
		INSERT INTO exercizer.usage_event (created, kind, subject_id, origin_subject_id, pack_slug, ref_id, user_id, quantity, training)
		SELECT NEW.created, 'distribution', NEW.subject_id, o.origin_id, o.pack_slug, NEW.id, NEW.owner,
			(SELECT count(*) FROM exercizer.subject_copy AS c WHERE c.subject_scheduled_id = NEW.id),
			COALESCE(NEW.is_training_mode, FALSE)
		FROM (SELECT * FROM exercizer.usage_origin(NEW.subject_id)) AS o;
	EXCEPTION WHEN OTHERS THEN
		RAISE WARNING '[exercizer] usage_event distribution %: %', NEW.id, SQLERRM;
	END;
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER usage_distribution AFTER INSERT ON exercizer.subject_scheduled
	DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE PROCEDURE exercizer.usage_on_distribution();

-- ── Copie rendue (et sa note, posée plus tard par la correction) ────────────────────────────────
CREATE FUNCTION exercizer.usage_on_copy() RETURNS TRIGGER AS $$
BEGIN
	BEGIN
		IF OLD.submitted_date IS NULL AND NEW.submitted_date IS NOT NULL THEN
			INSERT INTO exercizer.usage_event (created, kind, subject_id, origin_subject_id, pack_slug, ref_id, user_id, score_ratio, training)
			SELECT NEW.submitted_date, 'copy_submitted', ss.subject_id, o.origin_id, o.pack_slug, NEW.id, NEW.owner,
				exercizer.usage_ratio(COALESCE(NEW.final_score, NEW.calculated_score), ss.max_score),
				COALESCE(NEW.is_training_copy, FALSE)
			FROM exercizer.subject_scheduled AS ss
			LEFT JOIN LATERAL exercizer.usage_origin(ss.subject_id) AS o ON TRUE
			WHERE ss.id = NEW.subject_scheduled_id;
		ELSIF NEW.submitted_date IS NOT NULL AND (NEW.final_score IS DISTINCT FROM OLD.final_score
				OR NEW.calculated_score IS DISTINCT FROM OLD.calculated_score) THEN
			UPDATE exercizer.usage_event AS e
				SET score_ratio = exercizer.usage_ratio(COALESCE(NEW.final_score, NEW.calculated_score), ss.max_score)
				FROM exercizer.subject_scheduled AS ss
				WHERE e.kind = 'copy_submitted' AND e.ref_id = NEW.id AND ss.id = NEW.subject_scheduled_id;
		END IF;
	EXCEPTION WHEN OTHERS THEN
		RAISE WARNING '[exercizer] usage_event copy %: %', NEW.id, SQLERRM;
	END;
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER usage_copy AFTER UPDATE OF submitted_date, final_score, calculated_score ON exercizer.subject_copy
	FOR EACH ROW EXECUTE PROCEDURE exercizer.usage_on_copy();

-- ── Exercice terminé sur le site public par un usager connecté ──────────────────────────────────
CREATE FUNCTION exercizer.usage_on_practice_attempt() RETURNS TRIGGER AS $$
BEGIN
	BEGIN
		INSERT INTO exercizer.usage_event (created, kind, source, subject_id, origin_subject_id, pack_slug, ref_id, user_id, score_ratio)
		SELECT NEW.created, 'practice_completed', 'public', NEW.subject_id, o.origin_id, o.pack_slug, NEW.id, NEW.user_id,
			exercizer.usage_ratio(NEW.score, NEW.max_score)
		FROM (SELECT * FROM exercizer.usage_origin(NEW.subject_id)) AS o;
	EXCEPTION WHEN OTHERS THEN
		RAISE WARNING '[exercizer] usage_event practice_attempt %: %', NEW.id, SQLERRM;
	END;
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER usage_practice_attempt AFTER INSERT ON exercizer.practice_attempt
	FOR EACH ROW EXECUTE PROCEDURE exercizer.usage_on_practice_attempt();

-- ── Reprise de l'historique ─────────────────────────────────────────────────────────────────────
UPDATE exercizer.subject AS s SET catalog_origin_id = c.catalog_subject_id
	FROM exercizer.subject_catalog_copy AS c
	WHERE c.subject_id = s.id AND s.catalog_origin_id IS NULL;

INSERT INTO exercizer.usage_event (created, kind, subject_id, origin_subject_id, pack_slug, ref_id, user_id, structure_ids, backfilled)
SELECT c.created, 'catalog_copy', c.subject_id, c.catalog_subject_id, exercizer.usage_pack_slug(o.pack_global_id),
	c.id, c.user_id, c.structure_ids, TRUE
FROM exercizer.subject_catalog_copy AS c
JOIN exercizer.subject AS o ON o.id = c.catalog_subject_id;

INSERT INTO exercizer.usage_event (created, kind, subject_id, origin_subject_id, pack_slug, ref_id, user_id, quantity, training, backfilled)
SELECT ss.created, 'distribution', ss.subject_id, o.origin_id, o.pack_slug, ss.id, ss.owner,
	(SELECT count(*) FROM exercizer.subject_copy AS c WHERE c.subject_scheduled_id = ss.id),
	COALESCE(ss.is_training_mode, FALSE), TRUE
FROM exercizer.subject_scheduled AS ss
LEFT JOIN LATERAL exercizer.usage_origin(ss.subject_id) AS o ON TRUE;

INSERT INTO exercizer.usage_event (created, kind, subject_id, origin_subject_id, pack_slug, ref_id, user_id, score_ratio, training, backfilled)
SELECT c.submitted_date, 'copy_submitted', ss.subject_id, o.origin_id, o.pack_slug, c.id, c.owner,
	exercizer.usage_ratio(COALESCE(c.final_score, c.calculated_score), ss.max_score),
	COALESCE(c.is_training_copy, FALSE), TRUE
FROM exercizer.subject_copy AS c
JOIN exercizer.subject_scheduled AS ss ON ss.id = c.subject_scheduled_id
LEFT JOIN LATERAL exercizer.usage_origin(ss.subject_id) AS o ON TRUE
WHERE c.submitted_date IS NOT NULL;

INSERT INTO exercizer.usage_event (created, kind, source, subject_id, origin_subject_id, pack_slug, ref_id, user_id, score_ratio, backfilled)
SELECT a.created, 'practice_completed', 'public', a.subject_id, o.origin_id, o.pack_slug, a.id, a.user_id,
	exercizer.usage_ratio(a.score, a.max_score), TRUE
FROM exercizer.practice_attempt AS a
LEFT JOIN LATERAL exercizer.usage_origin(a.subject_id) AS o ON TRUE;
