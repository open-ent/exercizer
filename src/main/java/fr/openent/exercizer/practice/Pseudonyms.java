package fr.openent.exercizer.practice;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Le pseudo d'un usager dans les classements du site public. Le site est ouvert à tous et fréquenté par
 * des mineurs : le pseudo est la seule identité qu'on y montre, et on le garde sobre.
 *
 * <ul>
 *   <li>3 à 20 caractères : lettres (accents compris), chiffres, espace, tiret, tiret bas ; ni au début
 *   ni à la fin un espace ou un tiret ; pas deux espaces de suite ;</li>
 *   <li>refusé s'il contient un mot grossier ou injurieux courant, ou s'il imite un rôle officiel
 *   (« admin », « modérateur », « Open ENT »…) — comparaison sans casse, accents, espaces ni tirets,
 *   et avec les substitutions de chiffres les plus courantes (0→o, 1→i, 3→e, 4→a, 5→s, 7→t).</li>
 * </ul>
 * Une liste ne remplace pas une modération ; elle écarte l'évident.
 */
public final class Pseudonyms {

	public static final int MIN = 3;
	public static final int MAX = 20;

	private static final Pattern SHAPE = Pattern.compile("^[\\p{L}\\p{N}](?:[\\p{L}\\p{N}_-]| (?! ))*[\\p{L}\\p{N}]$");

	/** Racines refusées, déjà réduites (minuscules, sans accent, sans séparateur). */
	private static final List<String> BANNED = Arrays.asList(
			// rôles et marques
			"admin", "moderat", "superviseur", "openent", "entscolaire", "officiel", "support", "professeur",
			"directeur", "directrice", "proviseur",
			// grossièretés et injures courantes (français, anglais)
			"merde", "putain", "pute", "salope", "connard", "connasse", "conne", "encule", "enkule", "batard",
			"bite", "couille", "chatte", "nique", "niquer", "ntm", "fdp", "tg", "pd", "pede", "tapette", "gouine",
			"negre", "bougnoul", "youpin", "nazi", "hitler", "suicide", "viol", "porn", "sexe", "sex",
			"fuck", "shit", "bitch", "dick", "cunt", "whore", "nigg", "fag", "slut");

	/**
	 * Racines refusées seulement si elles forment tout le pseudo : trop courtes, ou contenues dans des
	 * mots innocents (« Monique », « Député », « habite », « violet », « Dickens », « fagot »).
	 */
	private static final List<String> WHOLE_ONLY = Arrays.asList("tg", "pd", "ntm", "fdp", "conne", "bite", "viol",
			"sex", "sexe", "nique", "niquer", "pute", "pede", "chatte", "dick", "fag");

	private Pseudonyms() {
	}

	/** Le pseudo nettoyé (espaces de bord retirés, normalisation Unicode NFC). */
	public static String clean(final String pseudo) {
		return pseudo == null ? "" : Normalizer.normalize(pseudo.trim(), Normalizer.Form.NFC);
	}

	/** Forme de comparaison : minuscules, sans accent ni séparateur, chiffres-lettres remplacés. */
	public static String reduce(final String pseudo) {
		final String noAccent = Normalizer.normalize(pseudo, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
		return noAccent.toLowerCase(Locale.ROOT).replaceAll("[\\s_-]", "")
				.replace('0', 'o').replace('1', 'i').replace('3', 'e').replace('4', 'a').replace('5', 's').replace('7', 't');
	}

	/**
	 * {@code null} si le pseudo convient, sinon le code d'erreur (clé i18n) :
	 * {@code exercizer.practice.pseudo.length}, {@code .shape} ou {@code .refused}.
	 */
	public static String problem(final String raw) {
		final String pseudo = clean(raw);
		final int length = pseudo.codePointCount(0, pseudo.length());
		if (length < MIN || length > MAX) return "exercizer.practice.pseudo.length";
		if (!SHAPE.matcher(pseudo).matches()) return "exercizer.practice.pseudo.shape";
		final String reduced = reduce(pseudo);
		for (final String root : BANNED) {
			if (WHOLE_ONLY.contains(root) ? reduced.equals(root) : reduced.contains(root)) {
				return "exercizer.practice.pseudo.refused";
			}
		}
		return null;
	}
}
