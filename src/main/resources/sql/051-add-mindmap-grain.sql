-- Carte mentale à compléter : une carte dont l'enseignant masque des étiquettes, que l'élève
-- retrouve.
--
-- Aucune table nouvelle. La carte (XML Wisemapping, le format du module mindmap) et les étiquettes
-- attendues vivent dans grain_data.custom_data, sur la forme des types « à zones » (10-12) :
--     { mindmap_xml, zones: [{id, answer}], options: [], answersType: 'text' | 'label' }
-- La correction automatique est donc celle des zones, inchangée, côté navigateur comme côté
-- serveur (frontend/src/correction.ts et practice/AutomaticCorrection.java).
--
-- isQuestion() repose sur grain_type_id > 3 : le type 14 est traité comme une question notée.
INSERT INTO exercizer.grain_type (id, name, public_name, illustration, is_in_list)
VALUES (14, 'mindmap', 'exercizer.grain.type.mindmap', 'mindmap', true)
ON CONFLICT (id) DO NOTHING;

SELECT setval('exercizer.grain_type_id_seq', (SELECT MAX(id) FROM exercizer.grain_type));
