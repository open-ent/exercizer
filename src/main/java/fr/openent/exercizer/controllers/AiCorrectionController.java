package fr.openent.exercizer.controllers;

import org.entcore.common.controller.ControllerHelper;
import org.entcore.common.sql.Sql;
import org.entcore.common.sql.SqlResult;
import org.entcore.common.user.UserUtils;

import fr.wseduc.rs.ApiDoc;
import fr.wseduc.rs.Post;
import fr.wseduc.security.ActionType;
import fr.wseduc.security.SecuredAction;
import fr.wseduc.webutils.http.Renders;
import fr.wseduc.webutils.request.RequestUtils;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;

/**
 * Correction par l'IA : pour les RÉPONSES RÉDIGÉES (type 5) d'une copie, que la correction
 * automatique ne note pas, l'IA de la plateforme PROPOSE une note et un commentaire
 * ({@code POST /dashboard/api/ai/exercizer-correct}). Rien n'est écrit ici : l'enseignant reprend
 * la proposition dans l'écran de correction et l'enregistre comme d'habitude
 * ({@code PUT /grain-copy/correct}).
 *
 * <p>Accès : l'enseignant qui a DISTRIBUÉ le devoir (comme {@code PUT /subject-copy/correct}),
 * vérifié dans la requête même, et le droit de la création assistée. Énoncés, corrigés et réponses
 * sont lus en base : le navigateur n'envoie que des identifiants.</p>
 */
public class AiCorrectionController extends ControllerHelper {

	private static final int OPEN_ANSWER = 5;
	private static final long TIMEOUT_MS = 2 * 60 * 1000L;
	private static final int MAX_ITEMS = 40;

	private final AiDashboard ai;

	public AiCorrectionController(final AiDashboard ai) {
		this.ai = ai;
	}

	@Post("/subject-copy/:id/ai-correction")
	@ApiDoc("Suggests a score and a comment for the open answers of a copy (nothing is saved).")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void suggest(final HttpServerRequest request) {
		final Long copyId;
		try {
			copyId = Long.parseLong(request.params().get("id"));
		} catch (NumberFormatException e) {
			badRequest(request);
			return;
		}
		UserUtils.getUserInfos(eb, request, user -> {
			if (!AiDashboard.allowed(user)) {
				unauthorized(request);
				return;
			}
			RequestUtils.bodyToJson(request, body -> {
				final JsonArray only = body.getJsonArray("grainCopyIds", new JsonArray());
				final JsonArray values = new JsonArray().add(copyId).add(user.getUserId()).add(OPEN_ANSWER);
				final StringBuilder filter = new StringBuilder();
				for (final Object id : only) {
					if (!(id instanceof Number)) continue;
					filter.append(filter.length() == 0 ? " AND gc.id IN (?" : ", ?");
					values.add(((Number) id).longValue());
				}
				if (filter.length() > 0) filter.append(')');

				// Le propriétaire du devoir DISTRIBUÉ, dans la requête : pas de copie d'autrui.
				final String query = "SELECT gc.id, gc.grain_copy_data, gs.grain_data FROM exercizer.grain_copy gc " +
						"JOIN exercizer.grain_scheduled gs ON gs.id = gc.grain_scheduled_id " +
						"JOIN exercizer.subject_copy sc ON sc.id = gc.subject_copy_id " +
						"JOIN exercizer.subject_scheduled ss ON ss.id = sc.subject_scheduled_id " +
						"WHERE gc.subject_copy_id = ? AND ss.owner = ? AND gc.grain_type_id = ?" + filter +
						" ORDER BY gc.order_by LIMIT " + MAX_ITEMS;
				Sql.getInstance().prepared(query, values, SqlResult.validResultHandler(rows -> {
					if (rows.isLeft()) {
						renderError(request);
						return;
					}
					final JsonArray items = new JsonArray();
					for (final Object row : rows.right().getValue()) {
						final JsonObject item = toItem((JsonObject) row);
						if (item != null) items.add(item);
					}
					if (items.isEmpty()) {
						Renders.renderJson(request, new JsonObject().put("suggestions", new JsonArray()));
						return;
					}
					final JsonObject payload = new JsonObject()
							.put("locale", body.getString("locale", localeOf(request)))
							.put("items", items);
					ai.post("exercizer-correct", request, payload, TIMEOUT_MS)
							.onSuccess(result -> Renders.renderJson(request, result))
							.onFailure(error -> {
								log.error("[Exercizer] Correction par l'IA de la copie " + copyId + " impossible", error);
								final int status = error instanceof AiDashboard.AiError ? ((AiDashboard.AiError) error).status : 502;
								Renders.renderJson(request, new JsonObject().put("error", error.getMessage()),
										status == 429 || status == 400 ? status : 502);
							});
				}));
			});
		});
	}

	/** Une ligne (grain de la copie + grain distribué) → la question confiée à l'IA. */
	private static JsonObject toItem(final JsonObject row) {
		final JsonObject copy = parse(row.getValue("grain_copy_data"));
		final JsonObject reference = parse(row.getValue("grain_data"));
		final JsonObject copyData = copy.getJsonObject("custom_copy_data", new JsonObject());
		final JsonObject custom = reference.getJsonObject("custom_data", new JsonObject());
		final String answer = copyData.getString("filled_answer", "");
		if (answer == null || answer.trim().isEmpty()) return null;
		final Object max = reference.getValue("max_score", copy.getValue("max_score"));
		return new JsonObject()
				.put("id", row.getLong("id"))
				.put("statement", firstNonEmpty(reference.getString("statement"), copy.getString("statement")))
				.put("modelAnswer", custom.getString("model_answer", ""))
				.put("explanation", reference.getString("answer_explanation", ""))
				.put("answer", answer)
				.put("maxScore", max instanceof Number ? ((Number) max).doubleValue() : parseDouble(max));
	}

	private static JsonObject parse(final Object value) {
		if (value instanceof JsonObject) return (JsonObject) value;
		if (value instanceof String) {
			try {
				return new JsonObject((String) value);
			} catch (Exception e) {
				return new JsonObject();
			}
		}
		return new JsonObject();
	}

	private static double parseDouble(final Object value) {
		try {
			return value == null ? 0 : Double.parseDouble(value.toString().replace(',', '.'));
		} catch (NumberFormatException e) {
			return 0;
		}
	}

	private static String firstNonEmpty(final String a, final String b) {
		return a != null && !a.trim().isEmpty() ? a : b == null ? "" : b;
	}

	/** La langue de l'interface de l'enseignant, pour celle des commentaires. */
	private static String localeOf(final HttpServerRequest request) {
		final String header = request.headers().get("Accept-Language");
		return header != null && header.toLowerCase().startsWith("en") ? "en" : "fr";
	}
}
