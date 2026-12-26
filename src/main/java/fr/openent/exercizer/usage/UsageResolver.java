package fr.openent.exercizer.usage;

import fr.wseduc.webutils.Either;
import io.vertx.core.Handler;
import io.vertx.core.Vertx;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import io.vertx.core.logging.Logger;
import io.vertx.core.logging.LoggerFactory;
import org.entcore.common.neo4j.Neo4j;
import org.entcore.common.neo4j.Neo4jResult;
import org.entcore.common.sql.Sql;
import org.entcore.common.sql.SqlResult;
import org.entcore.common.sql.SqlStatementsBuilder;

import java.util.HashSet;
import java.util.Set;

/**
 * Complète le journal d'usage (cf. sql/058-usage-journal.sql) avec ce que la base ne sait pas :
 * le profil et les établissements de l'acteur, lus dans l'annuaire par lots d'usagers. Les lignes
 * écrites par les déclencheurs arrivent avec {@code profile} NULL ; celles du site public les ont déjà.
 * Les établissements sont figés au moment de la résolution (quelques minutes après l'action ; à la
 * création du journal, ceux d'aujourd'hui pour tout l'historique).
 *
 * Une fois par jour : effacement des identifiants de plus de 13 mois (les compteurs restent).
 *
 * Idempotent : deux instances qui tournent en même temps écrivent la même chose.
 */
public class UsageResolver implements Handler<Long> {

	private static final Logger log = LoggerFactory.getLogger(UsageResolver.class);
	private static final String S = "exercizer.";
	static final int BATCH = 500;
	private static final long DAY_MS = 24L * 3600 * 1000;

	/** Ancré sur l'usager (UNWIND + recherche par la carte de propriétés) : rapide sur les deux moteurs. */
	static final String DIRECTORY_QUERY =
			"UNWIND $ids AS x MATCH (u:User {id: x}) " +
			"OPTIONAL MATCH (u)-[:IN]->(:ProfileGroup)-[:DEPENDS]->(s:Structure) " +
			"RETURN u.id AS id, head(u.profiles) AS profile, collect(DISTINCT s.id) AS structures";

	private final Vertx vertx;
	private boolean running = false;
	private long lastPurge = 0;

	public UsageResolver(final Vertx vertx) {
		this.vertx = vertx;
	}

	/** Toutes les {@code periodSeconds} secondes, et une première fois une minute après le démarrage. */
	public void schedule(final long periodSeconds) {
		vertx.setTimer(60_000L, t -> handle(t));
		vertx.setPeriodic(Math.max(30, periodSeconds) * 1000L, this);
	}

	@Override
	public void handle(final Long timerId) {
		if (running) return;
		running = true;
		purgeIfDue();
		resolveBatch();
	}

	private void resolveBatch() {
		final String pending = "SELECT DISTINCT user_id FROM " + S + "usage_event WHERE profile IS NULL AND user_id IS NOT NULL LIMIT " + BATCH;
		Sql.getInstance().raw(pending, SqlResult.validResultHandler(rows -> {
			if (rows.isLeft()) {
				log.error("[Exercizer] usage resolver: " + rows.left().getValue());
				running = false;
				return;
			}
			final JsonArray ids = new JsonArray();
			rows.right().getValue().forEach(r -> ids.add(((JsonObject) r).getString("user_id")));
			if (ids.isEmpty()) {
				running = false;
				return;
			}
			Neo4j.getInstance().execute(DIRECTORY_QUERY, new JsonObject().put("ids", ids),
					Neo4jResult.validResultHandler(found -> {
						if (found.isLeft()) {
							log.error("[Exercizer] usage resolver, directory: " + found.left().getValue());
							running = false;
							return;
						}
						write(ids, found.right().getValue(), done -> {
							running = false;
							// Un lot plein : il en reste sans doute (reprise de l'historique) ; on enchaîne.
							if (done.isRight() && ids.size() == BATCH) {
								vertx.setTimer(1000L, t -> handle(t));
							}
						});
					}));
		}));
	}

	private void write(final JsonArray ids, final JsonArray found, final Handler<Either<String, JsonObject>> done) {
		final SqlStatementsBuilder s = new SqlStatementsBuilder();
		final Set<String> resolved = new HashSet<>();
		for (final Object o : found) {
			final JsonObject user = (JsonObject) o;
			final String id = user.getString("id");
			if (id == null || !resolved.add(id)) continue;
			final JsonArray structures = user.getJsonArray("structures", new JsonArray());
			final StringBuilder joined = new StringBuilder();
			for (final Object st : structures) {
				if (st instanceof String && !((String) st).isEmpty()) {
					if (joined.length() > 0) joined.append(',');
					joined.append(st);
				}
			}
			s.prepared("UPDATE " + S + "usage_event SET profile = ?, " +
							"structure_ids = COALESCE(structure_ids, string_to_array(?, ',')::varchar[]) " +
							"WHERE user_id = ? AND profile IS NULL",
					new JsonArray().add(user.getString("profile", "unknown")).add(joined.toString()).add(id));
		}
		// Absent de l'annuaire (compte supprimé) : on ne le cherchera plus.
		for (final Object o : ids) {
			if (resolved.contains(o)) continue;
			s.prepared("UPDATE " + S + "usage_event SET profile = 'unknown', structure_ids = COALESCE(structure_ids, '{}') " +
					"WHERE user_id = ? AND profile IS NULL", new JsonArray().add(o));
		}
		Sql.getInstance().transaction(s.build(), SqlResult.validRowsResultHandler(result -> {
			if (result.isLeft()) {
				log.error("[Exercizer] usage resolver, write: " + result.left().getValue());
			}
			done.handle(result);
		}));
	}

	private void purgeIfDue() {
		final long now = System.currentTimeMillis();
		if (now - lastPurge < DAY_MS) return;
		lastPurge = now;
		// Seulement des lignes résolues : on ne perd pas l'établissement d'une action non encore rattachée.
		Sql.getInstance().raw("UPDATE " + S + "usage_event SET user_id = NULL WHERE user_id IS NOT NULL " +
				"AND profile IS NOT NULL AND created < NOW() - INTERVAL '13 months'", SqlResult.validRowsResultHandler(r -> {
			if (r.isLeft()) log.error("[Exercizer] usage purge: " + r.left().getValue());
		}));
	}
}
