package fr.openent.exercizer.practice;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * Le départ d'un essai sur le site public, daté et signé par le serveur : c'est LUI qui mesure le temps
 * mis, à la correction. Un temps envoyé par le navigateur serait trivial à falsifier (« 0 s ») et
 * fausserait le classement de chaque exercice.
 *
 * <p>Jeton : {@code <sujet>.<départ en ms>.<HMAC-SHA256>}, clé tirée au hasard au démarrage du module.
 * Après un redémarrage, les jetons en cours ne valent plus rien : l'essai est gardé, sans temps. Un
 * jeton n'est accepté que pour son sujet et pendant six heures ; le réutiliser ne fait qu'allonger
 * le temps mesuré.</p>
 */
public final class StartTokens {

	/** Au-delà de 6 h, la page est restée ouverte : ce n'est plus un temps. */
	public static final long MAX_SECONDS = 6 * 3600;

	private static final byte[] KEY = new byte[32];

	static {
		new SecureRandom().nextBytes(KEY);
	}

	private StartTokens() {
	}

	public static String issue(final long subjectId) {
		return issue(subjectId, System.currentTimeMillis());
	}

	static String issue(final long subjectId, final long startMillis) {
		final String payload = subjectId + "." + startMillis;
		return payload + "." + sign(payload);
	}

	/** Le temps écoulé depuis le départ, en secondes ; {@code null} si le jeton n'est pas valable. */
	public static Integer elapsedSeconds(final Object token, final long subjectId) {
		return elapsedSeconds(token, subjectId, System.currentTimeMillis());
	}

	static Integer elapsedSeconds(final Object token, final long subjectId, final long nowMillis) {
		if (!(token instanceof String)) return null;
		final String[] parts = ((String) token).split("\\.");
		if (parts.length != 3) return null;
		final String payload = parts[0] + "." + parts[1];
		if (!MessageDigest.isEqual(sign(payload).getBytes(StandardCharsets.US_ASCII),
				parts[2].getBytes(StandardCharsets.US_ASCII))) return null;
		try {
			if (Long.parseLong(parts[0]) != subjectId) return null;
			final long elapsed = (nowMillis - Long.parseLong(parts[1])) / 1000;
			return elapsed < 0 || elapsed > MAX_SECONDS ? null : (int) elapsed;
		} catch (NumberFormatException e) {
			return null;
		}
	}

	private static String sign(final String payload) {
		try {
			final Mac mac = Mac.getInstance("HmacSHA256");
			mac.init(new SecretKeySpec(KEY, "HmacSHA256"));
			return Base64.getUrlEncoder().withoutPadding().encodeToString(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
		} catch (Exception e) {
			throw new IllegalStateException("HmacSHA256", e);
		}
	}
}
