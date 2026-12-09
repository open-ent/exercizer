package fr.openent.exercizer.controllers;

import org.entcore.common.user.UserInfos;

import io.vertx.core.Future;
import io.vertx.core.Vertx;
import io.vertx.core.http.HttpClient;
import io.vertx.core.http.HttpClientOptions;
import io.vertx.core.http.HttpMethod;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.core.http.RequestOptions;
import io.vertx.core.json.JsonObject;

/**
 * L'IA de la plateforme, vue du module : les routes {@code /dashboard/api/ai/exercizer-*} du
 * dashboard, qui servent le modèle configuré par l'administrateur (Configuration → IA — Claude
 * Sonnet, le modèle de l'assistant).
 *
 * <p>Les cookies et l'agent de l'enseignant sont relayés : le dashboard l'identifie, applique SON
 * quota et lui impute la consommation. Il n'existe pas de clé de service à service.</p>
 *
 * <p>Accès : le droit de la création assistée ({@code SubjectController|generate}), vérifié sur la
 * session — pas de droit de workflow supplémentaire pour la correction.</p>
 */
public class AiDashboard {

	public static final String GENERATE_ACTION = "fr.openent.exercizer.controllers.SubjectController|generate";

	private final HttpClient client;
	private final String base;

	public AiDashboard(final Vertx vertx, final JsonObject config) {
		this.client = vertx.createHttpClient(new HttpClientOptions().setKeepAlive(false));
		final String dashboard = config.getString("ai-dashboard-url", config.getString("host", "http://localhost"));
		this.base = dashboard.replaceAll("/+$", "") + "/dashboard/api/ai/";
	}

	/** L'usager a-t-il le droit d'utiliser l'IA dans Exercices ? */
	public static boolean allowed(final UserInfos user) {
		return user != null && user.getAuthorizedActions() != null &&
				user.getAuthorizedActions().stream().anyMatch(a -> GENERATE_ACTION.equals(a.getName()));
	}

	/**
	 * {@code POST} sur une route IA du dashboard, au nom de l'auteur de {@code request}. Échoue avec
	 * le message d'erreur du dashboard ; {@link AiError#status} en garde le code HTTP.
	 */
	public Future<JsonObject> post(final String route, final HttpServerRequest request, final JsonObject payload,
			final long timeoutMs) {
		final RequestOptions options = new RequestOptions()
				.setMethod(HttpMethod.POST)
				.setAbsoluteURI(base + route)
				.setTimeout(timeoutMs)
				.putHeader("Content-Type", "application/json")
				.putHeader("Accept", "application/json");
		final String cookies = request.headers().get("Cookie");
		if (cookies != null) options.putHeader("Cookie", cookies);
		final String userAgent = request.headers().get("User-Agent");
		if (userAgent != null) options.putHeader("User-Agent", userAgent);

		return client.request(options)
				.compose(req -> req.send(payload.encode()))
				.compose(resp -> resp.body().map(buffer -> {
					JsonObject json;
					try {
						json = buffer.toJsonObject();
					} catch (Exception e) {
						throw new AiError(resp.statusCode(), "HTTP " + resp.statusCode());
					}
					if (resp.statusCode() != 200) {
						throw new AiError(resp.statusCode(), json.getString("error", "HTTP " + resp.statusCode()));
					}
					return json;
				}));
	}

	/** Erreur rendue par le dashboard, avec son code HTTP (429 : quota épuisé, 400 : IA non configurée…). */
	public static class AiError extends RuntimeException {
		public final int status;

		public AiError(final int status, final String message) {
			super(message);
			this.status = status;
		}
	}
}
