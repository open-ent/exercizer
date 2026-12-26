package fr.openent.exercizer.usage;

import io.vertx.core.json.JsonArray;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.*;

/**
 * Les requêtes de lecture du journal d'usage ({@code exercizer.usage_event}) : filtres communs,
 * indicateurs, ventilations. Aucune valeur de l'usager n'est concaténée : tout passe en paramètre, et
 * la dimension de ventilation est choisie dans une liste fermée.
 */
public final class UsageQuery {

	private static final String S = "exercizer.";
	static final int DEFAULT_LIMIT = 50;
	static final int MAX_LIMIT = 1000;
	/** Période par défaut : les 12 derniers mois. */
	static final int DEFAULT_DAYS = 365;

	/** Les ventilations offertes. */
	public enum Dimension { pack, subject, structure, level, discipline, week, month, profile }

	/** Les filtres d'une lecture, déjà validés. */
	public static final class Filters {
		LocalDate from;
		LocalDate to;
		/** {@code null} = tous les établissements (super-administrateur) ; vide = rien. */
		List<String> structures;
		boolean includeAnonymous;
		String pack;
		String level;
		String discipline;
		String source;
		/** Seulement les sujets venus du catalogue (packs compris), pas les sujets personnels. */
		boolean catalogOnly;

		public static Filters parse(final Map<String, String> params, final UsageScope scope) {
			final Filters f = new Filters();
			final LocalDate today = LocalDate.now();
			f.to = date(params.get("to"), today);
			f.from = date(params.get("from"), f.to.minusDays(DEFAULT_DAYS));
			if (f.from.isAfter(f.to)) {
				final LocalDate swap = f.from;
				f.from = f.to;
				f.to = swap;
			}
			final String structures = params.get("structures");
			f.structures = scope.restrict(structures == null ? null : Arrays.asList(structures.split(",")));
			f.includeAnonymous = scope.all() && f.structures == null;
			f.pack = trimmed(params.get("pack"));
			f.level = trimmed(params.get("level"));
			f.discipline = trimmed(params.get("discipline"));
			final String source = trimmed(params.get("source"));
			f.source = "ent".equals(source) || "public".equals(source) ? source : null;
			f.catalogOnly = "true".equals(params.get("catalog"));
			return f;
		}

		public boolean empty() {
			return structures != null && structures.isEmpty();
		}

		public LocalDate from() {
			return from;
		}

		public LocalDate to() {
			return to;
		}
	}

	/** Une requête prête : texte et paramètres. */
	public static final class Built {
		public final String sql;
		public final JsonArray values;

		Built(final String sql, final JsonArray values) {
			this.sql = sql;
			this.values = values;
		}
	}

	private UsageQuery() {
	}

	/** Les indicateurs, comptés sur les lignes {@code e} retenues. */
	static final String METRICS =
			"count(*) FILTER (WHERE e.kind = 'catalog_copy') AS catalog_copies, " +
			"count(*) FILTER (WHERE e.kind = 'distribution') AS distributions, " +
			"COALESCE(sum(e.quantity) FILTER (WHERE e.kind = 'distribution'), 0) AS pupils_assigned, " +
			"count(*) FILTER (WHERE e.kind = 'copy_submitted') AS copies_submitted, " +
			"count(*) FILTER (WHERE e.kind = 'practice_start') AS practice_starts, " +
			"count(*) FILTER (WHERE e.kind = 'practice_completed') AS practice_completed, " +
			"count(*) FILTER (WHERE e.kind = 'practice_completed' AND e.profile = 'anonymous') AS practice_anonymous, " +
			"count(DISTINCT e.user_id) FILTER (WHERE e.kind IN ('copy_submitted', 'practice_completed')) AS learners, " +
			"count(DISTINCT e.user_id) FILTER (WHERE e.kind IN ('catalog_copy', 'distribution')) AS teachers, " +
			"round(avg(e.score_ratio)::numeric, 3)::float8 AS success_rate";

	/** Le volume qui classe : ce que les élèves ont fait, puis ce que les enseignants ont lancé. */
	private static final String ACTIVITY = "(count(*) FILTER (WHERE e.kind IN ('copy_submitted', 'practice_completed')) * 1000 " +
			"+ count(*) FILTER (WHERE e.kind IN ('distribution', 'catalog_copy')))";

	/** La clause WHERE commune ; les paramètres sont ajoutés à {@code values}. */
	static String where(final Filters f, final JsonArray values) {
		final StringBuilder w = new StringBuilder(" WHERE e.created >= ?::date AND e.created < (?::date + 1)");
		values.add(f.from.toString()).add(f.to.toString());
		if (f.structures != null) {
			w.append(" AND e.structure_ids && string_to_array(?, ',')::varchar[]");
			values.add(String.join(",", f.structures));
		} else if (!f.includeAnonymous) {
			w.append(" AND e.profile IS DISTINCT FROM 'anonymous'");
		}
		if (f.pack != null) {
			w.append(" AND e.pack_slug = ?");
			values.add(f.pack);
		}
		if (f.level != null) {
			w.append(" AND EXISTS (SELECT 1 FROM " + S + "subject_level AS fl JOIN " + S +
					"subject_lesson_level AS fll ON fll.id = fl.level_id WHERE fl.subject_id = e.origin_subject_id AND fll.code = ?)");
			values.add(f.level);
		}
		if (f.discipline != null) {
			w.append(" AND EXISTS (SELECT 1 FROM " + S + "subject_discipline AS fd JOIN " + S +
					"subject_lesson_type AS fdt ON fdt.id = fd.discipline_id WHERE fd.subject_id = e.origin_subject_id AND fdt.code = ?)");
			values.add(f.discipline);
		}
		if (f.source != null) {
			w.append(" AND e.source = ?");
			values.add(f.source);
		}
		if (f.catalogOnly) {
			w.append(" AND EXISTS (SELECT 1 FROM " + S + "subject AS fo WHERE fo.id = e.origin_subject_id AND fo.is_library_subject = true)");
		}
		return w.toString();
	}

	/** Les totaux de la période, avec le nombre d'établissements actifs (dans le périmètre). */
	public static Built summary(final Filters f) {
		final JsonArray whereValues = new JsonArray();
		final String where = where(f, whereValues);
		final JsonArray values = new JsonArray().addAll(whereValues);
		String scoped = "";
		if (f.structures != null) {
			scoped = " AND st = ANY(string_to_array(?, ',')::varchar[])";
			values.add(String.join(",", f.structures));
		}
		values.addAll(whereValues);
		final String sql = "SELECT " + METRICS +
				", count(DISTINCT e.origin_subject_id) AS subjects, count(DISTINCT e.pack_slug) AS packs, " +
				"(SELECT count(DISTINCT st) FROM " + S + "usage_event AS e CROSS JOIN LATERAL unnest(e.structure_ids) AS st" +
				where + scoped + ") AS structures FROM " + S + "usage_event AS e" + where;
		return new Built(sql, values);
	}

	/** Une ventilation : une ligne par valeur de la dimension, avec ses indicateurs. */
	public static Built breakdown(final Filters f, final Dimension by, final Boolean ascending, final Integer limit) {
		final JsonArray values = new JsonArray();
		final String key;
		final String label;
		final String join;
		String extraWhere = "";
		final String extraColumns;
		final String order;
		switch (by) {
			case pack:
				key = "COALESCE(e.pack_slug, '')";
				label = key;
				join = "";
				extraColumns = "";
				order = null;
				break;
			case subject:
				key = "e.origin_subject_id";
				label = "max(s.title)";
				join = " LEFT JOIN " + S + "subject AS s ON s.id = e.origin_subject_id";
				extraColumns = ", max(e.pack_slug) AS pack, bool_or(COALESCE(s.is_library_subject, false)) AS catalog";
				order = null;
				break;
			case structure:
				key = "st";
				label = "st";
				join = " CROSS JOIN LATERAL unnest(e.structure_ids) AS st";
				extraColumns = "";
				order = null;
				break;
			case level:
				key = "l.code";
				label = "max(l.label)";
				join = " JOIN " + S + "subject_level AS sl ON sl.subject_id = e.origin_subject_id JOIN " + S +
						"subject_lesson_level AS l ON l.id = sl.level_id";
				extraColumns = ", min(l.rank) AS rank";
				order = "min(l.rank)";
				break;
			case discipline:
				key = "dt.code";
				label = "max(dt.label)";
				join = " JOIN " + S + "subject_discipline AS sd ON sd.subject_id = e.origin_subject_id JOIN " + S +
						"subject_lesson_type AS dt ON dt.id = sd.discipline_id";
				extraColumns = "";
				order = null;
				break;
			case week:
				key = "to_char(date_trunc('week', e.created), 'YYYY-MM-DD')";
				label = key;
				join = "";
				extraColumns = "";
				order = key;
				break;
			case month:
				key = "to_char(date_trunc('month', e.created), 'YYYY-MM')";
				label = key;
				join = "";
				extraColumns = "";
				order = key;
				break;
			default:
				key = "COALESCE(e.profile, 'unresolved')";
				label = key;
				join = "";
				extraColumns = "";
				order = null;
		}
		final String where = where(f, values);
		if (by == Dimension.structure && f.structures != null) {
			// Un enseignant de deux établissements : l'ADML de l'un ne voit pas la ligne de l'autre.
			extraWhere = " AND st = ANY(string_to_array(?, ',')::varchar[])";
			values.add(String.join(",", f.structures));
		}
		// Le temps et les niveaux se lisent dans leur ordre ; le reste, du plus utilisé au moins utilisé.
		final boolean ordered = order != null;
		final int max = limit == null || limit <= 0 ? (ordered || by == Dimension.discipline ? MAX_LIMIT : DEFAULT_LIMIT)
				: Math.min(limit, MAX_LIMIT);
		final String sort = ordered ? order + (Boolean.FALSE.equals(ascending) ? " DESC" : " ASC")
				: ACTIVITY + (Boolean.TRUE.equals(ascending) ? " ASC" : " DESC") + ", 1";
		final String sql = "SELECT " + key + " AS key, " + label + " AS label, " + METRICS + extraColumns +
				" FROM " + S + "usage_event AS e" + join + where + extraWhere +
				" GROUP BY " + key + " ORDER BY " + sort + " LIMIT " + max;
		return new Built(sql, values);
	}

	/**
	 * L'usage des sujets du catalogue publiés par un auteur : agrégats seulement, jamais de nom ni
	 * d'établissement, quel que soit l'endroit où ses sujets ont servi.
	 */
	public static Built authorSubjects(final String userId) {
		final String sql = "SELECT s.id AS key, s.title AS label, " + METRICS +
				", (SELECT count(DISTINCT st) FROM " + S + "usage_event AS x CROSS JOIN LATERAL unnest(x.structure_ids) AS st " +
				"WHERE x.origin_subject_id = s.id) AS structures " +
				"FROM " + S + "subject AS s LEFT JOIN " + S + "usage_event AS e ON e.origin_subject_id = s.id " +
				"WHERE s.owner = ? AND s.is_library_subject = true AND s.is_deleted = false " +
				"GROUP BY s.id, s.title ORDER BY " + ACTIVITY + " DESC, s.title LIMIT " + MAX_LIMIT;
		return new Built(sql, new JsonArray().add(userId));
	}

	private static LocalDate date(final String value, final LocalDate fallback) {
		if (value == null || value.trim().isEmpty()) return fallback;
		try {
			return LocalDate.parse(value.trim());
		} catch (DateTimeParseException e) {
			return fallback;
		}
	}

	private static String trimmed(final String value) {
		return value == null || value.trim().isEmpty() ? null : value.trim();
	}
}
