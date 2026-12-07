package fr.openent.exercizer.services.impl;

import fr.wseduc.webutils.Either;
import io.vertx.core.Handler;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.entcore.common.sql.Sql;
import org.entcore.common.sql.SqlResult;

import java.util.Collections;

/**
 * Site public d'entraînement (cf. sql/050-public-practice.sql) : sujets publiés hors connexion et
 * tentatives d'entraînement libre.
 *
 * Un sujet est PUBLIC s'il est au catalogue, publié par un modérateur ({@code is_public}) et, s'il vient
 * d'un pack, si ce pack est offert à tous : un pack réservé aux établissements abonnés n'est jamais
 * montré, même marqué. Avec {@code public-catalog.all-packs}, tout sujet d'un pack offert à tous est
 * public d'office, sans marque : les packs installés plus tard le sont aussi.
 */
public class PracticeServiceSqlImpl {

	private static final String S = "exercizer.";
	/** Nombre de tentatives renvoyées à l'usager. */
	/** La page « Mes résultats » montre tout l'historique : un plafond large, contre un compte abusif. */
	private static final int ATTEMPTS_LIMIT = 1000;

	private final Sql sql = Sql.getInstance();
	private final CatalogServiceSqlImpl catalog = new CatalogServiceSqlImpl();

	private static volatile boolean allPacks = false;

	/** Lit le bloc {@code public-catalog} de la configuration du module. */
	public static void configure(final JsonObject publicCatalog) {
		allPacks = publicCatalog != null && publicCatalog.getBoolean("all-packs", false);
	}

	public static boolean allPacks() {
		return allPacks;
	}

	/** « Publié sur le site public » : marqué par un modérateur, ou venu d'un pack si all-packs. */
	static String published() {
		return allPacks ? "(s.is_public = true OR s.pack_global_id IS NOT NULL)" : "s.is_public = true";
	}

	/** La condition « sujet public » sur {@code s}, sans paramètre. */
	static String publicGuard() {
		return "s.is_library_subject = true AND s.is_deleted = false AND " + published()
				+ CatalogSql.packAccessGuard(Collections.emptyList(), new JsonArray());
	}

	/** Le sujet public, ses grains (bruts, avec les réponses) et ses sections : à expurger par l'appelant. */
	public void subject(final Long id, final Handler<Either<String, JsonObject>> handler) {
		isPublic(id, isPublic -> {
			if (!isPublic) {
				handler.handle(new Either.Left<>("not.found"));
			} else {
				catalog.get(id, Collections.emptyList(), handler);
			}
		});
	}

	/** Les grains d'un sujet public, pour la correction. */
	public void referenceGrains(final Long id, final Handler<Either<String, JsonArray>> handler) {
		sql.prepared("SELECT g.id, g.grain_type_id, g.grain_data FROM " + S + "grain AS g JOIN " + S +
						"subject AS s ON s.id = g.subject_id WHERE s.id = ? AND " + publicGuard() +
						" ORDER BY g.order_by, g.id",
				new JsonArray().add(id), SqlResult.validResultHandler(handler));
	}

	public void isPublic(final Long id, final Handler<Boolean> handler) {
		sql.prepared("SELECT 1 FROM " + S + "subject AS s WHERE s.id = ? AND " + publicGuard(),
				new JsonArray().add(id), SqlResult.validResultHandler(event ->
						handler.handle(event.isRight() && !event.right().getValue().isEmpty())));
	}

	/**
	 * Le document de l'espace documentaire est-il cité par un sujet public (énoncé, grain, image) ?
	 * Seule condition pour le servir hors connexion : un id qui n'apparaît dans aucun sujet public
	 * reste privé. {@code docId} doit avoir été validé (uuid) par l'appelant.
	 */
	public void isPublicMedia(final String docId, final Handler<Boolean> handler) {
		final String pattern = "%/workspace/document/" + docId + "%";
		sql.prepared("SELECT 1 FROM " + S + "subject AS s WHERE " + publicGuard() + " AND (s.picture LIKE ? " +
						"OR s.description LIKE ? OR EXISTS (SELECT 1 FROM " + S + "grain AS g WHERE g.subject_id = s.id " +
						"AND g.grain_data LIKE ?)) LIMIT 1",
				new JsonArray().add(pattern).add(pattern).add(pattern), SqlResult.validResultHandler(event ->
						handler.handle(event.isRight() && !event.right().getValue().isEmpty())));
	}

	/** Publie ou retire un sujet DU CATALOGUE du site public. */
	public void setPublic(final Long id, final boolean value, final Handler<Either<String, JsonObject>> handler) {
		sql.prepared("UPDATE " + S + "subject SET is_public = ? WHERE id = ? AND is_library_subject = true " +
						"AND is_deleted = false RETURNING id, is_public",
				new JsonArray().add(value).add(id), SqlResult.validUniqueResultHandler(event -> {
					if (event.isRight() && event.right().getValue().isEmpty()) {
						handler.handle(new Either.Left<>("not.found"));
					} else {
						handler.handle(event);
					}
				}));
	}

	public void recordAttempt(final String userId, final Long subjectId, final double score, final double maxScore,
							  final JsonArray answers, final Integer durationSeconds,
							  final Handler<Either<String, JsonObject>> handler) {
		sql.prepared("INSERT INTO " + S + "practice_attempt (user_id, subject_id, score, max_score, answers, duration_seconds) " +
						"VALUES (?, ?, ?, ?, ?::jsonb, ?) RETURNING id, created",
				new JsonArray().add(userId).add(subjectId).add(score).add(maxScore).add(answers.encode()).add(durationSeconds),
				SqlResult.validUniqueResultHandler(handler));
	}

	/** Les tentatives de l'usager, les plus récentes d'abord, avec le titre et les rattachements du sujet. */
	public void attempts(final String userId, final Handler<Either<String, JsonArray>> handler) {
		sql.prepared("SELECT a.id, a.subject_id, s.title, a.score, a.max_score, a.created, a.duration_seconds, " +
						"s.time_limit_seconds, " +
						"COALESCE((SELECT json_agg(al.cfitem_id) FROM " + S + "subject_alignment AS al " +
						"WHERE al.subject_id = a.subject_id), '[]'::json) AS cfitem_ids " +
						"FROM " + S + "practice_attempt AS a JOIN " + S + "subject AS s ON s.id = a.subject_id " +
						"WHERE a.user_id = ? AND s.is_deleted = false ORDER BY a.created DESC LIMIT " + ATTEMPTS_LIMIT,
				new JsonArray().add(userId), SqlResult.validResultHandler(handler, "cfitem_ids"));
	}

	// ── Classements et pseudos (sql/054) ────────────────────────────────────────────

	/** Nombre de lignes d'un classement (la ligne de l'usager s'y ajoute s'il est plus loin). */
	public static final int LEADERBOARD_SIZE = 10;

	/**
	 * Le meilleur essai de chaque usager sur un sujet : meilleur ratio score / barème, puis temps le plus
	 * court (un essai sans temps mesuré vient après), puis le plus ancien. {@code where} filtre les essais.
	 */
	private static String bestPerUser(final String where, final String partition) {
		return "SELECT DISTINCT ON (" + partition + "a.user_id) a.subject_id, a.user_id, a.score, a.max_score, " +
				"a.duration_seconds, a.created, " +
				"(CASE WHEN a.max_score > 0 THEN a.score / a.max_score ELSE 0 END) AS ratio " +
				"FROM " + S + "practice_attempt AS a WHERE " + where + " " +
				"ORDER BY " + partition + "a.user_id, ratio DESC, a.duration_seconds ASC NULLS LAST, a.created ASC";
	}

	/**
	 * Le classement d'un sujet : les {@link #LEADERBOARD_SIZE} premiers, plus la ligne de l'usager s'il est
	 * plus loin. Chaque ligne : rang (ex æquo partagés), score, temps, pseudo (ou rien : anonyme), et
	 * {@code me}. L'identifiant des usagers ne sort JAMAIS de la requête. {@code userId} peut être nul.
	 */
	public void leaderboard(final Long subjectId, final String userId, final Handler<Either<String, JsonArray>> handler) {
		final String query = "WITH best AS (" + bestPerUser("a.subject_id = ?", "") + "), " +
				"ranked AS (SELECT b.*, " +
				"RANK() OVER (ORDER BY ratio DESC, duration_seconds ASC NULLS LAST) AS rank, " +
				"ROW_NUMBER() OVER (ORDER BY ratio DESC, duration_seconds ASC NULLS LAST, created ASC) AS pos, " +
				"COUNT(*) OVER () AS total FROM best AS b) " +
				"SELECT r.rank, r.pos, r.score, r.max_score, r.duration_seconds, r.total, p.pseudo, " +
				"COALESCE(r.user_id = ?, false) AS me " +
				"FROM ranked AS r LEFT JOIN " + S + "practice_profile AS p ON p.user_id = r.user_id " +
				"WHERE r.pos <= ? OR COALESCE(r.user_id = ?, false) ORDER BY r.pos";
		final JsonArray params = new JsonArray().add(subjectId);
		if (userId == null) params.addNull(); else params.add(userId);
		params.add(LEADERBOARD_SIZE);
		if (userId == null) params.addNull(); else params.add(userId);
		sql.prepared(query, params, SqlResult.validResultHandler(handler));
	}

	/** Le rang de l'usager dans le classement de chaque sujet qu'il a fait : {subject_id, rank, total}. */
	public void ranks(final String userId, final Handler<Either<String, JsonArray>> handler) {
		final String query = "WITH best AS (" + bestPerUser("a.subject_id IN (SELECT DISTINCT subject_id FROM " + S +
				"practice_attempt WHERE user_id = ?)", "a.subject_id, ") + "), " +
				"ranked AS (SELECT subject_id, user_id, " +
				"RANK() OVER (PARTITION BY subject_id ORDER BY ratio DESC, duration_seconds ASC NULLS LAST) AS rank, " +
				"COUNT(*) OVER (PARTITION BY subject_id) AS total FROM best) " +
				"SELECT subject_id, rank, total FROM ranked WHERE user_id = ?";
		sql.prepared(query, new JsonArray().add(userId).add(userId), SqlResult.validResultHandler(handler));
	}

	/**
	 * Le pseudo de l'usager, et {@code removed} : la modération lui a retiré un pseudo depuis sa dernière
	 * visite (sql/055) — « Mes résultats » le lui dit.
	 */
	public void pseudo(final String userId, final Handler<Either<String, JsonObject>> handler) {
		sql.prepared("SELECT (SELECT pseudo FROM " + S + "practice_profile WHERE user_id = ?) AS pseudo, " +
						"EXISTS (SELECT 1 FROM " + S + "practice_pseudo_moderation WHERE user_id = ? AND NOT seen) AS removed",
				new JsonArray().add(userId).add(userId), SqlResult.validUniqueResultHandler(handler));
	}

	/** L'usager a vu que son pseudo avait été retiré (il en pose un autre, ou reste anonyme). */
	public void moderationSeen(final String userId) {
		sql.prepared("UPDATE " + S + "practice_pseudo_moderation SET seen = true WHERE user_id = ? AND NOT seen",
				new JsonArray().add(userId), SqlResult.validRowsResultHandler(ignored -> { }));
	}

	/** Le pseudo est-il interdit par la modération ? (forme réduite, cf. {@code Pseudonyms.reduce}) */
	public void isBanned(final String pseudo, final Handler<Boolean> handler) {
		sql.prepared("SELECT 1 FROM " + S + "practice_banned_pseudo WHERE reduced = ?",
				new JsonArray().add(fr.openent.exercizer.practice.Pseudonyms.reduce(pseudo)),
				SqlResult.validResultHandler(event -> handler.handle(event.isRight() && !event.right().getValue().isEmpty())));
	}

	// ── Modération des pseudos (modérateurs du catalogue, sql/055) ───────────────────

	public static final int MODERATION_PAGE = 50;

	/**
	 * L'écran de modération : les pseudos (les plus récents d'abord, filtrés par {@code q}), avec le nombre
	 * d'exercices où chacun est classé ; les pseudos interdits ; les dernières décisions. Le pseudo, unique,
	 * sert de clé : l'identité de son auteur ne sort jamais.
	 */
	public void moderation(final String q, final int offset, final Handler<Either<String, JsonObject>> handler) {
		final String like = "%" + (q == null ? "" : q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")) + "%";
		sql.prepared("SELECT p.pseudo, p.modified, " +
						"(SELECT COUNT(DISTINCT a.subject_id) FROM " + S + "practice_attempt AS a WHERE a.user_id = p.user_id) AS exercises, " +
						"COUNT(*) OVER () AS total FROM " + S + "practice_profile AS p WHERE p.pseudo ILIKE ? " +
						"ORDER BY p.modified DESC LIMIT " + MODERATION_PAGE + " OFFSET ?",
				new JsonArray().add(like).add(Math.max(0, offset)), SqlResult.validResultHandler(pseudos -> {
					if (pseudos.isLeft()) {
						handler.handle(new Either.Left<>(pseudos.left().getValue()));
						return;
					}
					sql.prepared("SELECT pseudo, banned_by_name, created FROM " + S + "practice_banned_pseudo " +
							"ORDER BY created DESC LIMIT 500", new JsonArray(), SqlResult.validResultHandler(banned -> {
						if (banned.isLeft()) {
							handler.handle(new Either.Left<>(banned.left().getValue()));
							return;
						}
						sql.prepared("SELECT pseudo, action, moderator_name, created FROM " + S + "practice_pseudo_moderation " +
								"ORDER BY created DESC LIMIT 20", new JsonArray(), SqlResult.validResultHandler(log -> {
							if (log.isLeft()) {
								handler.handle(new Either.Left<>(log.left().getValue()));
								return;
							}
							reports(reports -> {
								if (reports.isLeft()) {
									handler.handle(new Either.Left<>(reports.left().getValue()));
									return;
								}
								final JsonArray rows = pseudos.right().getValue();
								handler.handle(new Either.Right<>(new JsonObject()
										.put("pseudos", rows)
										.put("total", rows.isEmpty() ? 0 : rows.getJsonObject(0).getLong("total", 0L))
										.put("banned", banned.right().getValue())
										.put("log", log.right().getValue())
										.put("reports", reports.right().getValue())));
							});
						}));
					}));
				}));
	}

	/**
	 * Retire un pseudo (son auteur redevient anonyme et en est prévenu), et l'interdit si {@code ban}. Rend
	 * l'erreur {@code not.found} si personne ne le porte.
	 */
	public void removePseudo(final String pseudo, final boolean ban, final String moderatorId, final String moderatorName,
							 final Handler<Either<String, JsonObject>> handler) {
		sql.prepared("SELECT pseudo FROM " + S + "practice_profile WHERE lower(pseudo) = lower(?)",
				new JsonArray().add(pseudo), SqlResult.validUniqueResultHandler(found -> {
					if (found.isLeft() || found.right().getValue().getString("pseudo") == null) {
						handler.handle(new Either.Left<>("not.found"));
						return;
					}
					final String exact = found.right().getValue().getString("pseudo");
					final org.entcore.common.sql.SqlStatementsBuilder s = new org.entcore.common.sql.SqlStatementsBuilder();
					s.prepared("INSERT INTO " + S + "practice_pseudo_moderation (user_id, pseudo, action, moderator_id, moderator_name) " +
									"SELECT user_id, pseudo, ?, ?, ? FROM " + S + "practice_profile WHERE pseudo = ?",
							new JsonArray().add(ban ? "ban" : "remove").add(moderatorId).add(moderatorName).add(exact));
					if (ban) {
						s.prepared("INSERT INTO " + S + "practice_banned_pseudo (reduced, pseudo, banned_by, banned_by_name) " +
										"VALUES (?, ?, ?, ?) ON CONFLICT (reduced) DO NOTHING",
								new JsonArray().add(fr.openent.exercizer.practice.Pseudonyms.reduce(exact)).add(exact)
										.add(moderatorId).add(moderatorName));
					}
					s.prepared("DELETE FROM " + S + "practice_profile WHERE pseudo = ?", new JsonArray().add(exact));
					s.prepared("UPDATE " + S + "practice_pseudo_report SET handled = true WHERE lower(pseudo) = lower(?) AND NOT handled",
							new JsonArray().add(exact));
					sql.transaction(s.build(), SqlResult.validRowsResultHandler(done -> handler.handle(done.isLeft()
							? new Either.Left<>(done.left().getValue())
							: new Either.Right<>(new JsonObject().put("pseudo", exact).put("banned", ban)))));
				}));
	}

	// ── Signalements (sql/056) ──────────────────────────────────────────────────────

	/** Signalements ouverts par jour et par usager, au plus. */
	public static final int REPORTS_PER_DAY = 20;

	/**
	 * Les pseudos signalés, encore portés : nombre de signalements, par motif, date du dernier. Jamais
	 * l'auteur d'un signalement.
	 */
	public void reports(final Handler<Either<String, JsonArray>> handler) {
		sql.prepared("SELECT p.pseudo, COUNT(*) AS count, MAX(r.created) AS last, " +
						"COUNT(*) FILTER (WHERE r.reason = 'rude') AS rude, " +
						"COUNT(*) FILTER (WHERE r.reason = 'identity') AS identity, " +
						"COUNT(*) FILTER (WHERE r.reason = 'impersonation') AS impersonation, " +
						"COUNT(*) FILTER (WHERE r.reason = 'other') AS other " +
						"FROM " + S + "practice_pseudo_report AS r JOIN " + S + "practice_profile AS p ON lower(p.pseudo) = lower(r.pseudo) " +
						"WHERE NOT r.handled GROUP BY p.pseudo ORDER BY count DESC, last DESC LIMIT 200",
				new JsonArray(), SqlResult.validResultHandler(handler));
	}

	/** Nombre de pseudos signalés à traiter (le bouton des modérateurs). */
	public void reportsCount(final Handler<Either<String, JsonObject>> handler) {
		sql.prepared("SELECT COUNT(DISTINCT lower(p.pseudo)) AS count FROM " + S + "practice_pseudo_report AS r JOIN " + S +
						"practice_profile AS p ON lower(p.pseudo) = lower(r.pseudo) WHERE NOT r.handled",
				new JsonArray(), SqlResult.validUniqueResultHandler(handler));
	}

	/**
	 * Signale un pseudo. Erreurs : {@code not.found} (personne ne le porte), {@code own} (le sien),
	 * {@code too.many} (plus de {@link #REPORTS_PER_DAY} en 24 h). Un second signalement du même pseudo
	 * par le même usager, encore ouvert, ne compte pas deux fois ({@code already: true}).
	 */
	public void report(final String reporterId, final String pseudo, final String reason,
					   final Handler<Either<String, JsonObject>> handler) {
		sql.prepared("SELECT p.user_id, " +
						"(SELECT COUNT(*) FROM " + S + "practice_pseudo_report WHERE reporter_id = ? AND created > NOW() - INTERVAL '1 day') AS today " +
						"FROM (SELECT ?::varchar AS q) AS x LEFT JOIN " + S + "practice_profile AS p ON lower(p.pseudo) = lower(x.q)",
				new JsonArray().add(reporterId).add(pseudo), SqlResult.validUniqueResultHandler(found -> {
					if (found.isLeft()) {
						handler.handle(new Either.Left<>(found.left().getValue()));
						return;
					}
					final JsonObject row = found.right().getValue();
					if (row.getString("user_id") == null) {
						handler.handle(new Either.Left<>("not.found"));
					} else if (reporterId.equals(row.getString("user_id"))) {
						handler.handle(new Either.Left<>("own"));
					} else if (row.getLong("today", 0L) >= REPORTS_PER_DAY) {
						handler.handle(new Either.Left<>("too.many"));
					} else {
						sql.prepared("INSERT INTO " + S + "practice_pseudo_report (pseudo, reporter_id, reason) VALUES (?, ?, ?) " +
										"ON CONFLICT (reporter_id, lower(pseudo)) WHERE NOT handled DO NOTHING RETURNING id",
								new JsonArray().add(pseudo).add(reporterId).add(reason), SqlResult.validResultHandler(inserted ->
										handler.handle(inserted.isLeft()
												? new Either.Left<>(inserted.left().getValue())
												: new Either.Right<>(new JsonObject().put("already", inserted.right().getValue().isEmpty())))));
					}
				}));
	}

	/** Ignore les signalements d'un pseudo (il reste) ; journalisé. */
	public void dismissReports(final String pseudo, final String moderatorId, final String moderatorName,
							   final Handler<Either<String, JsonObject>> handler) {
		final org.entcore.common.sql.SqlStatementsBuilder s = new org.entcore.common.sql.SqlStatementsBuilder();
		s.prepared("INSERT INTO " + S + "practice_pseudo_moderation (user_id, pseudo, action, moderator_id, moderator_name, seen) " +
						"SELECT '', pseudo, 'dismiss', ?, ?, true FROM " + S + "practice_profile WHERE lower(pseudo) = lower(?)",
				new JsonArray().add(moderatorId).add(moderatorName).add(pseudo));
		s.prepared("UPDATE " + S + "practice_pseudo_report SET handled = true WHERE lower(pseudo) = lower(?) AND NOT handled",
				new JsonArray().add(pseudo));
		sql.transaction(s.build(), SqlResult.validRowsResultHandler(handler));
	}

	/** Lève l'interdiction d'un pseudo : il pourra de nouveau être choisi. */
	public void unbanPseudo(final String pseudo, final String moderatorId, final String moderatorName,
							final Handler<Either<String, JsonObject>> handler) {
		final org.entcore.common.sql.SqlStatementsBuilder s = new org.entcore.common.sql.SqlStatementsBuilder();
		final String reduced = fr.openent.exercizer.practice.Pseudonyms.reduce(pseudo);
		s.prepared("INSERT INTO " + S + "practice_pseudo_moderation (user_id, pseudo, action, moderator_id, moderator_name, seen) " +
						"SELECT '', pseudo, 'unban', ?, ?, true FROM " + S + "practice_banned_pseudo WHERE reduced = ?",
				new JsonArray().add(moderatorId).add(moderatorName).add(reduced));
		s.prepared("DELETE FROM " + S + "practice_banned_pseudo WHERE reduced = ?", new JsonArray().add(reduced));
		sql.transaction(s.build(), SqlResult.validRowsResultHandler(handler));
	}

	/**
	 * Pose (ou change) le pseudo, déjà validé ({@code Pseudonyms}). Un pseudo déjà pris par un autre usager,
	 * sans tenir compte de la casse, rend l'erreur {@code exercizer.practice.pseudo.taken}.
	 */
	public void savePseudo(final String userId, final String pseudo, final Handler<Either<String, JsonObject>> handler) {
		sql.prepared("INSERT INTO " + S + "practice_profile (user_id, pseudo) VALUES (?, ?) " +
						"ON CONFLICT (user_id) DO UPDATE SET pseudo = EXCLUDED.pseudo, modified = NOW() RETURNING pseudo",
				new JsonArray().add(userId).add(pseudo), SqlResult.validUniqueResultHandler(event -> {
					if (event.isLeft() && event.left().getValue() != null
							&& event.left().getValue().contains("practice_profile_pseudo_idx")) {
						handler.handle(new Either.Left<>("exercizer.practice.pseudo.taken"));
					} else {
						handler.handle(event);
					}
				}));
	}

	/** Retire le pseudo : l'usager redevient anonyme dans les classements. */
	public void deletePseudo(final String userId, final Handler<Either<String, JsonObject>> handler) {
		sql.prepared("DELETE FROM " + S + "practice_profile WHERE user_id = ?", new JsonArray().add(userId),
				SqlResult.validRowsResultHandler(handler));
	}
}
