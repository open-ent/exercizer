package fr.openent.exercizer.usage;

import io.vertx.core.json.JsonArray;
import io.vertx.core.logging.Logger;
import io.vertx.core.logging.LoggerFactory;
import org.entcore.common.sql.Sql;
import org.entcore.common.sql.SqlResult;
import org.entcore.common.user.UserInfos;

/**
 * Les lignes du journal d'usage que la base ne peut pas écrire seule (cf. sql/058-usage-journal.sql) :
 * ce qui se passe sur le site public sans rien y enregistrer. L'ouverture d'un exercice, et
 * l'exercice terminé par un visiteur anonyme. Celui d'un usager connecté est journalisé par le
 * déclencheur de {@code practice_attempt}.
 *
 * L'écriture ne bloque ni ne fait échouer la requête de l'usager : une erreur est seulement journalisée.
 */
public final class UsageJournal {

	private static final Logger log = LoggerFactory.getLogger(UsageJournal.class);
	private static final String INSERT = "INSERT INTO exercizer.usage_event (kind, source, subject_id, origin_subject_id, " +
			"pack_slug, user_id, profile, structure_ids, score_ratio) " +
			"SELECT ?, 'public', ?, o.origin_id, o.pack_slug, ?, ?, string_to_array(?, ',')::varchar[], " +
			"exercizer.usage_ratio(?::float8, ?::float8) FROM exercizer.usage_origin(?::bigint) AS o";

	/** Robots d'indexation et navigateurs automatisés : ils exécutent le lecteur, ils ne consomment rien. */
	private static final java.util.regex.Pattern ROBOT = java.util.regex.Pattern.compile(
			"bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl|wget|python", java.util.regex.Pattern.CASE_INSENSITIVE);

	private UsageJournal() {
	}

	/** Un navigateur sans User-Agent ou qui se déclare robot ne compte pas. */
	public static boolean robot(final String userAgent) {
		return userAgent == null || userAgent.trim().isEmpty() || ROBOT.matcher(userAgent).find();
	}

	/** Un exercice ouvert sur le site public, par un visiteur ({@code user} nul) ou un usager connecté. */
	public static void practiceStart(final Long subjectId, final UserInfos user) {
		insert("practice_start", subjectId, user, null, null);
	}

	/** Un exercice terminé par un visiteur anonyme. */
	public static void anonymousCompletion(final Long subjectId, final double score, final double maxScore) {
		insert("practice_completed", subjectId, null, score, maxScore);
	}

	private static void insert(final String kind, final Long subjectId, final UserInfos user,
							   final Double score, final Double maxScore) {
		final JsonArray values = new JsonArray().add(kind).add(subjectId);
		if (user == null) {
			values.addNull().add("anonymous").add("");
		} else {
			values.add(user.getUserId()).add(user.getType() == null ? "unknown" : user.getType())
					.add(user.getStructures() == null ? "" : String.join(",", user.getStructures()));
		}
		values.add(score).add(maxScore).add(subjectId);
		Sql.getInstance().prepared(INSERT, values, SqlResult.validRowsResultHandler(result -> {
			if (result.isLeft()) {
				log.warn("[Exercizer] usage event " + kind + " not recorded: " + result.left().getValue());
			}
		}));
	}
}
