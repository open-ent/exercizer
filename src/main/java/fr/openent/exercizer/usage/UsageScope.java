package fr.openent.exercizer.usage;

import org.entcore.common.user.UserInfos;

import java.util.*;

/**
 * Ce qu'un usager voit de la consommation des exercices (cf. sql/058-usage-journal.sql).
 *
 * <ul>
 *   <li>le super-administrateur voit tout, y compris les visiteurs anonymes du site public ;</li>
 *   <li>l'ADML, le référent de collectivité et l'inspection voient les établissements de leur
 *       périmètre (le {@code scope} de leur fonction, qu'entcore étend déjà aux établissements
 *       rattachés quand elle est octroyée avec {@code inherit}) ;</li>
 *   <li>personne d'autre : on n'ouvre pas de droit workflow, il n'y a donc rien à attribuer.</li>
 * </ul>
 *
 * Le périmètre est imposé par le serveur : un filtre d'établissements demandé hors périmètre est
 * restreint à l'intersection, jamais élargi.
 */
public final class UsageScope {

	static final List<String> SCOPED_FUNCTIONS = Arrays.asList("ADMIN_LOCAL", "ADMIN_COLLECTIVITE", "ADMIN_INSPECTION");

	private final boolean all;
	private final Set<String> structures;

	private UsageScope(final boolean all, final Set<String> structures) {
		this.all = all;
		this.structures = structures;
	}

	public static UsageScope of(final UserInfos user) {
		if (user == null) return new UsageScope(false, Collections.emptySet());
		final Map<String, List<String>> scopes = new HashMap<>();
		if (user.getFunctions() != null) {
			user.getFunctions().forEach((code, function) ->
					scopes.put(code, function == null ? null : function.getScope()));
		}
		return from(scopes, user.getType());
	}

	/** Le périmètre d'un usager, d'après ses fonctions (code → établissements) et son type. */
	static UsageScope from(final Map<String, List<String>> functionScopes, final String type) {
		if ("SUPERADMIN".equalsIgnoreCase(type) || functionScopes.containsKey("SUPER_ADMIN")) {
			return new UsageScope(true, Collections.emptySet());
		}
		final Set<String> structures = new TreeSet<>();
		for (final String code : SCOPED_FUNCTIONS) {
			final List<String> scope = functionScopes.get(code);
			if (scope != null) {
				scope.stream().filter(s -> s != null && !s.isEmpty()).forEach(structures::add);
			}
		}
		return new UsageScope(false, structures);
	}

	public boolean allowed() {
		return all || !structures.isEmpty();
	}

	/** Tout voir : pas de filtre d'établissement imposé, et les visiteurs anonymes en plus. */
	public boolean all() {
		return all;
	}

	public Set<String> structures() {
		return Collections.unmodifiableSet(structures);
	}

	/**
	 * Les établissements à retenir : {@code null} = aucun filtre (super-administrateur sans demande).
	 * Une liste vide = rien à montrer (demande entièrement hors périmètre).
	 */
	public List<String> restrict(final Collection<String> requested) {
		final List<String> asked = requested == null ? Collections.emptyList()
				: requested.stream().filter(s -> s != null && !s.trim().isEmpty()).map(String::trim)
				.distinct().collect(java.util.stream.Collectors.toList());
		if (all) return asked.isEmpty() ? null : asked;
		if (asked.isEmpty()) return new ArrayList<>(structures);
		final List<String> kept = new ArrayList<>();
		for (final String id : asked) if (structures.contains(id)) kept.add(id);
		return kept;
	}
}
