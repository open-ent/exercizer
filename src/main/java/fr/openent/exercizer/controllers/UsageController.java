package fr.openent.exercizer.controllers;

import fr.openent.exercizer.usage.UsageCsv;
import fr.openent.exercizer.usage.UsageQuery;
import fr.openent.exercizer.usage.UsageScope;
import fr.wseduc.rs.ApiDoc;
import fr.wseduc.rs.Get;
import fr.wseduc.security.ActionType;
import fr.wseduc.security.SecuredAction;
import fr.wseduc.webutils.I18n;
import io.vertx.core.Handler;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.entcore.common.controller.ControllerHelper;
import static org.entcore.common.http.response.DefaultResponseHandler.arrayResponseHandler;
import org.entcore.common.neo4j.Neo4j;
import org.entcore.common.neo4j.Neo4jResult;
import org.entcore.common.sql.Sql;
import org.entcore.common.sql.SqlResult;
import org.entcore.common.user.UserInfos;
import org.entcore.common.user.UserUtils;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Consommation des exercices (cf. sql/058-usage-journal.sql) : totaux, ventilations et export, lus dans
 * le journal d'usage.
 *
 * Accès (cf. {@link UsageScope}) : le super-administrateur voit tout ; l'ADML, le référent de
 * collectivité et l'inspection voient leur périmètre ; personne d'autre (403). Pas de droit workflow à
 * attribuer. Un auteur voit, en agrégats, ce que deviennent ses sujets publiés au catalogue
 * ({@code /usage/my-subjects}).
 */
public class UsageController extends ControllerHelper {

	@Get("/usage/summary")
	@ApiDoc("Exercise consumption totals over a period, within the caller's scope. Filters: from, to (YYYY-MM-DD), "
			+ "structures (comma-separated ids), pack, level, discipline (codes), source (ent|public).")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void summary(final HttpServerRequest request) {
		withFilters(request, (user, filters) -> {
			if (filters.empty()) {
				renderJson(request, emptySummary(filters));
				return;
			}
			final UsageQuery.Built q = UsageQuery.summary(filters);
			Sql.getInstance().prepared(q.sql, q.values, SqlResult.validUniqueResultHandler(result -> {
				if (result.isLeft()) {
					renderError(request, new JsonObject().put("error", result.left().getValue()));
				} else {
					renderJson(request, result.right().getValue()
							.put("from", filters.from().toString()).put("to", filters.to().toString()));
				}
			}));
		});
	}

	@Get("/usage/breakdown")
	@ApiDoc("Exercise consumption broken down by: pack, subject, structure, level, discipline, week, month, profile "
			+ "(param by). Same filters as /usage/summary, plus order (asc|desc) and limit.")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void breakdown(final HttpServerRequest request) {
		withFilters(request, (user, filters) -> rows(request, filters, rows -> renderJson(request, rows)));
	}

	@Get("/usage/export.csv")
	@ApiDoc("The breakdown of /usage/breakdown as a CSV file (semicolon-separated, UTF-8 with BOM, for spreadsheets).")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void export(final HttpServerRequest request) {
		withFilters(request, (user, filters) -> rows(request, filters, rows -> {
			final String by = dimension(request).name();
			final String csv = UsageCsv.write(rows);
			request.response()
					.putHeader("Content-Type", "text/csv; charset=utf-8")
					.putHeader("Content-Disposition", "attachment; filename=\"consommation-exercices-" + by + "-"
							+ filters.from() + "-" + filters.to() + ".csv\"")
					.end(io.vertx.core.buffer.Buffer.buffer(csv.getBytes(StandardCharsets.UTF_8)));
		}));
	}

	@Get("/usage/my-subjects")
	@ApiDoc("Usage of the catalog subjects published by the caller: copies, distributions, submitted copies, "
			+ "public-site attempts, number of schools. Aggregates only.")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void mySubjects(final HttpServerRequest request) {
		UserUtils.getUserInfos(eb, request, user -> {
			if (user == null) {
				unauthorized(request);
				return;
			}
			final UsageQuery.Built q = UsageQuery.authorSubjects(user.getUserId());
			Sql.getInstance().prepared(q.sql, q.values, SqlResult.validResultHandler(arrayResponseHandler(request)));
		});
	}

	// ── Outils ──────────────────────────────────────────────────────────────────

	private interface FiltersHandler {
		void handle(UserInfos user, UsageQuery.Filters filters);
	}

	private void withFilters(final HttpServerRequest request, final FiltersHandler next) {
		UserUtils.getUserInfos(eb, request, user -> {
			final UsageScope scope = UsageScope.of(user);
			if (!scope.allowed()) {
				forbidden(request, "exercizer.usage.forbidden");
				return;
			}
			final Map<String, String> params = new HashMap<>();
			request.params().forEach(e -> params.put(e.getKey(), e.getValue()));
			next.handle(user, UsageQuery.Filters.parse(params, scope));
		});
	}

	private static UsageQuery.Dimension dimension(final HttpServerRequest request) {
		try {
			return UsageQuery.Dimension.valueOf(request.params().get("by"));
		} catch (IllegalArgumentException | NullPointerException e) {
			return UsageQuery.Dimension.pack;
		}
	}

	/** Les lignes de la ventilation demandée, libellés traduits et établissements nommés. */
	private void rows(final HttpServerRequest request, final UsageQuery.Filters filters, final Handler<JsonArray> next) {
		if (filters.empty()) {
			next.handle(new JsonArray());
			return;
		}
		final UsageQuery.Dimension by = dimension(request);
		final String order = request.params().get("order");
		final Boolean ascending = "asc".equals(order) ? Boolean.TRUE : "desc".equals(order) ? Boolean.FALSE : null;
		Integer limit = null;
		try {
			limit = Integer.valueOf(request.params().get("limit"));
		} catch (NumberFormatException e) {
			// limite par défaut
		}
		final UsageQuery.Built q = UsageQuery.breakdown(filters, by, ascending, limit);
		Sql.getInstance().prepared(q.sql, q.values, SqlResult.validResultHandler(result -> {
			if (result.isLeft()) {
				renderError(request, new JsonObject().put("error", result.left().getValue()));
				return;
			}
			final JsonArray rows = result.right().getValue();
			if (by == UsageQuery.Dimension.level || by == UsageQuery.Dimension.discipline) {
				final String lang = I18n.acceptLanguage(request);
				rows.forEach(r -> {
					final JsonObject row = (JsonObject) r;
					final String label = row.getString("label");
					if (label != null) {
						row.put("label", I18n.getInstance().translate(label, I18n.DEFAULT_DOMAIN, lang));
					}
				});
			}
			if (by == UsageQuery.Dimension.structure) {
				nameStructures(rows, next);
			} else {
				next.handle(rows);
			}
		}));
	}

	static final String STRUCTURES_QUERY = "UNWIND $ids AS x MATCH (s:Structure {id: x}) "
			+ "RETURN s.id AS id, s.name AS name, s.UAI AS uai, s.zipCode AS zipCode";

	private void nameStructures(final JsonArray rows, final Handler<JsonArray> next) {
		final JsonArray ids = new JsonArray();
		rows.forEach(r -> ids.add(((JsonObject) r).getString("key")));
		if (ids.isEmpty()) {
			next.handle(rows);
			return;
		}
		Neo4j.getInstance().execute(STRUCTURES_QUERY, new JsonObject().put("ids", ids), Neo4jResult.validResultHandler(found -> {
			final Map<String, JsonObject> byId = new HashMap<>();
			if (found.isRight()) {
				found.right().getValue().forEach(s -> byId.put(((JsonObject) s).getString("id"), (JsonObject) s));
			}
			rows.forEach(r -> {
				final JsonObject row = (JsonObject) r;
				final JsonObject structure = byId.get(row.getString("key"));
				if (structure != null) {
					row.put("label", structure.getString("name", row.getString("key")))
							.put("uai", structure.getString("uai"))
							.put("zipCode", structure.getString("zipCode"));
				}
			});
			next.handle(rows);
		}));
	}

	private static JsonObject emptySummary(final UsageQuery.Filters filters) {
		final JsonObject empty = new JsonObject();
		for (final String key : new String[]{"catalog_copies", "distributions", "pupils_assigned", "copies_submitted",
				"practice_starts", "practice_completed", "practice_anonymous", "learners", "teachers", "subjects",
				"packs", "structures"}) {
			empty.put(key, 0);
		}
		return empty.putNull("success_rate").put("from", filters.from().toString()).put("to", filters.to().toString());
	}
}
