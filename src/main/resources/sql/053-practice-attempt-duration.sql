-- Site public d'entraînement : le temps mis par l'usager à chaque essai, en secondes, mesuré par le
-- navigateur (du clic sur « Commencer » d'un exercice chronométré, ou de l'ouverture de la page, à la
-- correction). Affiché dans « Mes résultats » avec le meilleur temps par exercice. NULL : essai
-- antérieur à la mesure, ou temps non transmis.
ALTER TABLE exercizer.practice_attempt ADD COLUMN duration_seconds INTEGER NULL
    CONSTRAINT practice_attempt_duration_check CHECK (duration_seconds IS NULL OR duration_seconds >= 0);
