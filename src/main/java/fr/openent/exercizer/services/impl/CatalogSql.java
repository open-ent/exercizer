package fr.openent.exercizer.services.impl;

import io.vertx.core.json.JsonArray;
import org.entcore.common.sql.Sql;
import org.entcore.common.sql.SqlStatementsBuilder;

/**
 * Requêtes partagées autour du classement d'un sujet par niveau et matière (cf. sql/041-subject-catalog.sql).
 *
 * Le classement suit le sujet partout où il est recopié : duplication, publication au catalogue,
 * copie depuis le catalogue.
 */
final class CatalogSql {

    /**
     * Accès d'un enseignant aux sujets venus d'un pack (colonne {@code pack_global_id}) : seulement si
     * son établissement y est abonné, ou si le pack est offert à tous ({@code structure_id = '*'}).
     * Les autres sujets du catalogue — publiés par des enseignants — restent ouverts à tous.
     * Ajoute ses paramètres à {@code values}.
     */
    static String packAccessGuard(final java.util.List<String> structures, final JsonArray values) {
        final StringBuilder guard = new StringBuilder(" AND (s.pack_global_id IS NULL OR EXISTS (SELECT 1 FROM ")
                .append("exercizer.subject_access AS a WHERE a.subject_id = s.id ")
                .append("AND (a.structure_id = '*'");
        if (structures != null && !structures.isEmpty()) {
            guard.append(" OR a.structure_id IN ").append(Sql.listPrepared(structures));
            structures.forEach(values::add);
        }
        return guard.append(")))").toString();
    }


    private static final String SCHEMA = "exercizer.";

    private CatalogSql() {}

    /**
     * Les signaux d'usage d'un sujet {@code s} du catalogue (cf. sql/046-catalog-quality.sql) : nombre de
     * copies, d'établissements qui l'ont copié, note moyenne (arrondie au dixième, null sans avis) et
     * nombre d'avis.
     */
    static String usageColumns() {
        return "(SELECT count(*) FROM " + SCHEMA + "subject_catalog_copy AS c WHERE c.catalog_subject_id = s.id) AS copy_count, " +
                "(SELECT count(DISTINCT st) FROM " + SCHEMA + "subject_catalog_copy AS c " +
                "CROSS JOIN LATERAL unnest(c.structure_ids) AS st WHERE c.catalog_subject_id = s.id) AS structure_count, " +
                "(SELECT round(avg(r.rating), 1)::float8 FROM " + SCHEMA + "subject_catalog_review AS r " +
                "WHERE r.catalog_subject_id = s.id) AS rating_avg, " +
                "(SELECT count(*) FROM " + SCHEMA + "subject_catalog_review AS r WHERE r.catalog_subject_id = s.id) AS rating_count, " +
                // Fait par des élèves : copies rendues dans l'ENT et exercices terminés sur le site public (sql/058).
                "(SELECT count(*) FROM " + SCHEMA + "usage_event AS ue WHERE ue.origin_subject_id = s.id " +
                "AND ue.kind IN ('copy_submitted', 'practice_completed')) AS done_count";
    }

    /**
     * Note la copie {@code newSubjectId} d'un sujet du catalogue, faite par l'usager depuis ces
     * établissements — sauf si l'usager en est l'auteur : il ne compte pas parmi ses utilisateurs. À
     * placer après l'insertion du sujet copié, dans la même transaction.
     */
    static void recordCopy(final SqlStatementsBuilder s, final Number catalogSubjectId, final Number newSubjectId,
                           final String userId, final java.util.List<String> structures) {
        s.prepared("INSERT INTO " + SCHEMA + "subject_catalog_copy (catalog_subject_id, subject_id, user_id, structure_ids) " +
                        "SELECT c.id, n.id, ?, string_to_array(?, ',')::varchar[] FROM " + SCHEMA + "subject AS c, " +
                        SCHEMA + "subject AS n WHERE c.id = ? AND n.id = ? AND c.owner <> ?",
                new JsonArray().add(userId).add(structures == null ? "" : String.join(",", structures))
                        .add(catalogSubjectId).add(newSubjectId).add(userId));
    }

    /**
     * Un sujet dupliqué garde le sujet du catalogue dont il descend (cf. sql/058-usage-journal.sql) :
     * ses distributions et ses copies comptent pour ce sujet et pour son pack. La reprise depuis le
     * catalogue, elle, est posée par le déclencheur de subject_catalog_copy.
     */
    static void copyOrigin(final SqlStatementsBuilder s, final Number newSubjectId, final Number fromSubjectId) {
        s.prepared("UPDATE " + SCHEMA + "subject AS n SET catalog_origin_id = f.catalog_origin_id FROM " + SCHEMA +
                        "subject AS f WHERE n.id = ? AND f.id = ? AND f.catalog_origin_id IS NOT NULL",
                new JsonArray().add(newSubjectId).add(fromSubjectId));
    }

    /** Recopie les niveaux et les matières d'un sujet sur un autre. */
    static void copyClassification(final SqlStatementsBuilder s, final Number newSubjectId, final Number fromSubjectId) {
        s.prepared("INSERT INTO " + SCHEMA + "subject_level (subject_id, level_id) " +
                        "SELECT ?, level_id FROM " + SCHEMA + "subject_level WHERE subject_id = ?",
                new JsonArray().add(newSubjectId).add(fromSubjectId));
        s.prepared("INSERT INTO " + SCHEMA + "subject_discipline (subject_id, discipline_id) " +
                        "SELECT ?, discipline_id FROM " + SCHEMA + "subject_discipline WHERE subject_id = ?",
                new JsonArray().add(newSubjectId).add(fromSubjectId));
    }

    /** Recopie les rattachements d'un sujet aux programmes (cf. {@link ProgrammeSql}) sur un autre. */
    static void copyAlignments(final SqlStatementsBuilder s, final Number newSubjectId, final Number fromSubjectId) {
        s.prepared("INSERT INTO " + SCHEMA + "subject_alignment (subject_id, cfitem_id) " +
                        "SELECT ?, cfitem_id FROM " + SCHEMA + "subject_alignment WHERE subject_id = ? ON CONFLICT DO NOTHING",
                new JsonArray().add(newSubjectId).add(fromSubjectId));
    }

    /**
     * Remplace le classement d'un sujet. Un id inconnu du référentiel est ignoré (INSERT…SELECT sur le
     * référentiel) plutôt que de faire échouer toute la transaction sur une clé étrangère.
     */
    static void replaceClassification(final SqlStatementsBuilder s, final Number subjectId,
                                      final JsonArray levelIds, final JsonArray disciplineIds) {
        s.prepared("DELETE FROM " + SCHEMA + "subject_level WHERE subject_id = ?", new JsonArray().add(subjectId));
        s.prepared("DELETE FROM " + SCHEMA + "subject_discipline WHERE subject_id = ?", new JsonArray().add(subjectId));
        for (Object levelId : levelIds) {
            s.prepared("INSERT INTO " + SCHEMA + "subject_level (subject_id, level_id) " +
                            "SELECT ?, id FROM " + SCHEMA + "subject_lesson_level WHERE id = ? ON CONFLICT DO NOTHING",
                    new JsonArray().add(subjectId).add(levelId));
        }
        for (Object disciplineId : disciplineIds) {
            s.prepared("INSERT INTO " + SCHEMA + "subject_discipline (subject_id, discipline_id) " +
                            "SELECT ?, id FROM " + SCHEMA + "subject_lesson_type WHERE id = ? ON CONFLICT DO NOTHING",
                    new JsonArray().add(subjectId).add(disciplineId));
        }
    }
}
