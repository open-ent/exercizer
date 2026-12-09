-- Localiser sur une carte : une carte muette et des noms, que l'élève pose à la souris ; on mesure
-- l'écart de chaque point au vrai lieu, en km.
--
-- Aucune table nouvelle. Tout vit dans grain_data.custom_data :
--     { map: {base: 'france'|'europe'|'monde'|null, bbox: [ouest, sud, est, nord]},
--       _guideImage (si base est nulle), places: [{id, name, lon, lat}], km_zero }
-- et la copie de l'élève reçoit les NOMS seulement, ses points allant dans answers: [{id, lon, lat}].
-- Note = barème × max(0, 1 − total des km / (km_zero × nombre de lieux)) : frontend/src/geolocate.ts,
-- porté à la lettre dans practice/AutomaticCorrection.java.
--
-- isQuestion() repose sur grain_type_id > 3 : le type 15 est traité comme une question notée.
INSERT INTO exercizer.grain_type (id, name, public_name, illustration, is_in_list)
VALUES (15, 'geolocate', 'exercizer.grain.type.geolocate', 'geolocate', true)
ON CONFLICT (id) DO NOTHING;

SELECT setval('exercizer.grain_type_id_seq', (SELECT MAX(id) FROM exercizer.grain_type));
