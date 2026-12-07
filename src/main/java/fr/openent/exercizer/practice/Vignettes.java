package fr.openent.exercizer.practice;

import io.vertx.core.json.JsonArray;
import io.vertx.core.logging.Logger;
import io.vertx.core.logging.LoggerFactory;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Les vignettes illustrées des packs, affichées sur les cartes du site public.
 *
 * <p>Une vignette par pack, dessinée selon une charte commune (packs/commun-vignettes/CHARTE.md) et
 * publiée sous {@code public/assets/img/packs/<dossier>.svg}. La liste des dossiers illustrés,
 * {@code /practice/vignettes.json}, est écrite par le même outil : une carte dont le pack n'a pas
 * (encore) de vignette garde son monogramme, sans image cassée.</p>
 *
 * <p>Le pack d'un sujet se lit dans son identifiant global :
 * {@code urn:oeip:1.1:resource:<source>:<dossier>.<ressource>}.</p>
 */
public final class Vignettes {

	public static final String PATH = "/exercizer/public/assets/img/packs/";
	private static final Pattern PACK = Pattern.compile("^urn:oeip:[^:]+:resource:[^:]+:([a-z0-9-]+)\\.");
	private static final Logger log = LoggerFactory.getLogger(Vignettes.class);
	private static final Set<String> AVAILABLE = load();

	private Vignettes() {
	}

	/** Le dossier du pack d'où vient le sujet, ou une chaîne vide. */
	public static String pack(final String packGlobalId) {
		if (packGlobalId == null) return "";
		final Matcher m = PACK.matcher(packGlobalId);
		return m.find() ? m.group(1) : "";
	}

	/** L'adresse de la vignette du pack, ou une chaîne vide s'il n'en a pas. */
	public static String url(final String pack) {
		return pack != null && AVAILABLE.contains(pack) ? PATH + pack + ".svg" : "";
	}

	/**
	 * L'aperçu de partage (og:image) d'une vignette : un PNG 1200×630 rendu à côté du SVG, que Facebook,
	 * LinkedIn, X et les messageries acceptent (pas le SVG). Vide si {@code cover} l'est.
	 */
	public static String apercu(final String cover) {
		if (cover == null || !cover.startsWith(PATH) || !cover.endsWith(".svg")) return "";
		return PATH + "og/" + cover.substring(PATH.length(), cover.length() - 4) + ".png";
	}

	private static Set<String> load() {
		try (InputStream in = Vignettes.class.getResourceAsStream("/practice/vignettes.json")) {
			if (in == null) return Collections.emptySet();
			final Set<String> set = new HashSet<>();
			for (final Object o : new JsonArray(new String(in.readAllBytes(), StandardCharsets.UTF_8))) {
				if (o instanceof String) set.add((String) o);
			}
			return Collections.unmodifiableSet(set);
		} catch (final Exception e) {
			log.warn("[Exercizer] vignettes des packs illisibles : cartes sans image", e);
			return Collections.emptySet();
		}
	}
}
