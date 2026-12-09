package fr.openent.exercizer.controllers;

import static org.entcore.common.http.response.DefaultResponseHandler.arrayResponseHandler;

import java.util.Collections;

import org.entcore.common.controller.ControllerHelper;
import org.entcore.common.sql.Sql;
import org.entcore.common.sql.SqlResult;
import org.entcore.common.user.UserInfos;
import org.entcore.common.user.UserUtils;

import fr.wseduc.rs.ApiDoc;
import fr.wseduc.rs.Delete;
import fr.wseduc.rs.Get;
import fr.wseduc.rs.Post;
import fr.wseduc.security.ActionType;
import fr.wseduc.security.SecuredAction;
import fr.wseduc.webutils.http.Renders;
import fr.wseduc.webutils.request.RequestUtils;
import io.vertx.core.Handler;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;

/**
 * Création assistée en arrière-plan (cf. sql/048-assisted-generation.sql).
 *
 * <p>Le navigateur a LU le devoir (texte du PDF ou reconnaissance de caractères) ; il confie ici
 * ce texte, et l'image des premières pages, puis rend la main à l'enseignant. Ou bien l'enseignant
 * a rempli une CONSIGNE (niveau, notion, types de questions : {@code mode: "prompt"}) et le sujet
 * est rédigé par l'IA ({@code POST /dashboard/api/ai/exercizer-prompt}). Le serveur demande
 * le brouillon à l'IA du dashboard ({@code POST /dashboard/api/ai/exercizer-generate}) en relayant
 * les cookies de l'enseignant — quota et consommation sont les siens —, comme le wiki. Le brouillon
 * (ou l'erreur) est enregistré, et l'enseignant est prévenu par le fil d'actualité
 * ({@code exercizer.generated_ok} / {@code exercizer.generated_error}). Il le relit ensuite dans
 * l'écran de relecture ; rien n'est créé avant qu'il valide.</p>
 *
 * <p>Droit : celui de la création assistée ({@code SubjectController|generate}), vérifié sur la
 * session. Chacun ne voit que ses générations.</p>
 */
public class AssistedGenerationController extends ControllerHelper {

	private static final String TABLE = "exercizer.assisted_generation";
	/** Un modèle local sur processeur met plusieurs minutes ; au-delà, on abandonne. */
	private static final long TIMEOUT_MS = 10 * 60 * 1000L;
	/** Une génération restée « en cours » plus longtemps a été perdue (redémarrage du module). */
	private static final String STALE = "15 minutes";
	private static final int MAX_PENDING = 3;

	private final AiDashboard ai;

	public AssistedGenerationController(final AiDashboard ai) {
		this.ai = ai;
	}

	@Post("/assisted-generations")
	@ApiDoc("Starts an assisted generation in the background and returns its id at once.")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void start(final HttpServerRequest request) {
		withGenerator(request, user -> RequestUtils.bodyToJson(request, body -> {
			// Deux sources : un devoir LU (texte numéroté, images) ou une CONSIGNE de l'enseignant.
			final boolean fromPrompt = "prompt".equals(body.getString("mode"));
			final JsonArray lines = body.getJsonArray("lines", new JsonArray());
			final JsonObject prompt = body.getJsonObject("prompt", new JsonObject());
			if (fromPrompt ? prompt.getString("topic", "").trim().isEmpty() && prompt.getString("instructions", "").trim().isEmpty()
					: lines.isEmpty()) {
				badRequest(request, fromPrompt ? "exercizer.ai.prompt.error.empty" : "exercizer.digitize.error.empty");
				return;
			}
			final String locale = body.getString("locale", "fr");
			final JsonObject input = fromPrompt
					? new JsonObject().put("mode", "prompt").put("prompt", prompt)
					: new JsonObject()
							.put("source", body.getJsonArray("source", new JsonArray()))
							.put("figures", body.getJsonArray("figures", new JsonArray()));
			Sql.getInstance().prepared(
					"SELECT count(*) AS pending FROM " + TABLE + " WHERE owner = ? AND status = 'pending' AND created > NOW() - INTERVAL '" + STALE + "'",
					new JsonArray().add(user.getUserId()),
					SqlResult.validUniqueResultHandler(count -> {
						if (count.isLeft()) {
							renderError(request);
							return;
						}
						if (count.right().getValue().getLong("pending", 0L) >= MAX_PENDING) {
							Renders.renderJson(request, new JsonObject().put("error", "exercizer.assisted.error.busy"), 429);
							return;
						}
						Sql.getInstance().prepared(
								"INSERT INTO " + TABLE + " (owner, title, folder_id, document_id, document_name, input) " +
										"VALUES (?, ?, ?, ?, ?, ?::jsonb) RETURNING id, title, status, created",
								new JsonArray()
										.add(user.getUserId())
										.add(trim(body.getString("title"), 255))
										.add(body.getValue("folderId") instanceof Number ? body.getLong("folderId") : null)
										.add(trim(body.getString("documentId"), 36))
										.add(trim(body.getString("documentName"), 255))
										.add(input.encode()),
								SqlResult.validUniqueResultHandler(inserted -> {
									if (inserted.isLeft()) {
										renderError(request);
										return;
									}
									final JsonObject generation = inserted.right().getValue();
									Renders.renderJson(request, generation, 201);
									final JsonObject payload = fromPrompt
											? prompt.copy().put("locale", locale)
											: new JsonObject()
													.put("lines", lines)
													.put("images", body.getJsonArray("images", new JsonArray()))
													.put("locale", locale);
									generate(request, user, generation.getLong("id"), generation.getString("title"),
											fromPrompt ? "exercizer-prompt" : "exercizer-generate", payload);
								}));
					}));
		}));
	}

	@Get("/assisted-generations")
	@ApiDoc("Lists the current user's assisted generations, without their drafts.")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void list(final HttpServerRequest request) {
		withGenerator(request, user -> Sql.getInstance().prepared(
				"SELECT id, title, document_name, " + statusColumn() + ", error, created, modified FROM " + TABLE +
						" WHERE owner = ? ORDER BY created DESC",
				new JsonArray().add(user.getUserId()), SqlResult.validResultHandler(arrayResponseHandler(request))));
	}

	@Get("/assisted-generations/:id")
	@ApiDoc("Returns one of the current user's assisted generations, with its draft.")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void get(final HttpServerRequest request) {
		final Long id = idParam(request);
		if (id == null) return;
		withGenerator(request, user -> Sql.getInstance().prepared(
				"SELECT id, title, folder_id, document_id, document_name, " + statusColumn() +
						", input, draft, error, created, modified FROM " + TABLE + " WHERE id = ? AND owner = ?",
				new JsonArray().add(id).add(user.getUserId()),
				SqlResult.validUniqueResultHandler(result -> {
					if (result.isLeft()) {
						renderError(request);
					} else if (result.right().getValue().isEmpty()) {
						notFound(request);
					} else {
						final JsonObject generation = result.right().getValue();
						// Les colonnes JSONB reviennent en texte : rendues en objets.
						for (final String column : new String[] { "input", "draft" }) {
							final Object value = generation.getValue(column);
							if (value instanceof String) generation.put(column, new JsonObject((String) value));
						}
						Renders.renderJson(request, generation);
					}
				})));
	}

	@Delete("/assisted-generations/:id")
	@ApiDoc("Deletes one of the current user's assisted generations.")
	@SecuredAction(value = "", type = ActionType.AUTHENTICATED)
	public void remove(final HttpServerRequest request) {
		final Long id = idParam(request);
		if (id == null) return;
		UserUtils.getUserInfos(eb, request, user -> {
			if (user == null) {
				unauthorized(request);
				return;
			}
			Sql.getInstance().prepared("DELETE FROM " + TABLE + " WHERE id = ? AND owner = ?",
					new JsonArray().add(id).add(user.getUserId()),
					SqlResult.validRowsResultHandler(result -> {
						if (result.isLeft()) renderError(request);
						else Renders.noContent(request);
					}));
		});
	}

	// ── La génération, en arrière-plan ─────────────────────────────────────────

	private void generate(final HttpServerRequest request, final UserInfos user, final Long id, final String title,
			final String route, final JsonObject payload) {
		ai.post(route, request, payload, TIMEOUT_MS)
				.onSuccess(draft -> finish(request, user, id, title, "ready", draft, null))
				.onFailure(error -> {
					log.error("[Exercizer] Création assistée " + id + " impossible", error);
					finish(request, user, id, title, "error", null, error.getMessage());
				});
	}

	private void finish(final HttpServerRequest request, final UserInfos user, final Long id, final String title,
			final String status, final JsonObject draft, final String error) {
		Sql.getInstance().prepared(
				"UPDATE " + TABLE + " SET status = ?, draft = ?::jsonb, error = ?, modified = NOW() WHERE id = ?",
				new JsonArray().add(status).add(draft == null ? null : draft.encode()).add(trim(error, 2000)).add(id),
				SqlResult.validRowsResultHandler(updated -> {
					if (updated.isLeft()) {
						log.error("[Exercizer] Création assistée " + id + " : résultat non enregistré " + updated.left().getValue());
						return;
					}
					final JsonObject params = new JsonObject()
							.put("exerciseGeneratedUri", pathPrefix + "#/subject/generate/" + id)
							.put("subjectTitle", title == null || title.isEmpty() ? "…" : title)
							.put("disableAntiFlood", true);
					notification.notifyTimeline(request, "exercizer.generated_" + ("ready".equals(status) ? "ok" : "error"),
							user, Collections.singletonList(user.getUserId()), params);
				}));
	}

	// ── Garde-fous ──────────────────────────────────────────────────────────────

	/** Une génération « en cours » depuis trop longtemps a été perdue : elle est rendue en erreur. */
	private static String statusColumn() {
		return "CASE WHEN status = 'pending' AND created < NOW() - INTERVAL '" + STALE + "' THEN 'error' ELSE status END AS status";
	}

	private void withGenerator(final HttpServerRequest request, final Handler<UserInfos> action) {
		UserUtils.getUserInfos(eb, request, user -> {
			if (!AiDashboard.allowed(user)) {
				unauthorized(request);
			} else {
				action.handle(user);
			}
		});
	}

	private Long idParam(final HttpServerRequest request) {
		try {
			return Long.parseLong(request.params().get("id"));
		} catch (NumberFormatException e) {
			badRequest(request);
			return null;
		}
	}

	private static String trim(final String value, final int max) {
		if (value == null) return null;
		final String trimmed = value.trim();
		return trimmed.length() > max ? trimmed.substring(0, max) : trimmed;
	}
}
