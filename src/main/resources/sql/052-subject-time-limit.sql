-- Temps limité : l'élève dispose d'un nombre de secondes pour faire le sujet, décompté à partir du
-- moment où il ouvre sa copie (et non de la publication : chacun a le même temps). Choisi sur le
-- sujet par l'enseignant, recopié sur la distribution au moment où elle est créée — c'est elle que
-- lit l'écran de l'élève, comme pour large_display (sql/043). NULL : pas de limite.
ALTER TABLE exercizer.subject ADD COLUMN time_limit_seconds INTEGER NULL
    CONSTRAINT subject_time_limit_seconds_check CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0);
ALTER TABLE exercizer.subject_scheduled ADD COLUMN time_limit_seconds INTEGER NULL
    CONSTRAINT subject_scheduled_time_limit_seconds_check CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0);

-- Ouverture de la copie par l'élève : le départ du chrono, posé une seule fois par le serveur
-- (POST /subject-copy/:id/start). Le temps accordé est time_limit_seconds + extra_time_minutes
-- (prolongation par élève du pilotage, sql/036) ; au-delà, le serveur refuse les réponses.
ALTER TABLE exercizer.subject_copy ADD COLUMN started_at TIMESTAMP NULL;
