package fr.openent.exercizer.practice;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.LongSupplier;

/**
 * Une valeur coûteuse à calculer, gardée en mémoire un temps donné, recalculée par UN SEUL appel à la fois.
 *
 * <p>Une fois périmée, elle est encore servie tout de suite pendant qu'elle se recalcule en arrière-plan :
 * personne n'attend un recalcul, sauf au tout premier (où il n'y a rien à servir). Sans cela, chaque requête
 * arrivée après l'échéance lançait son propre recalcul ; sous la visite d'un robot, des dizaines tournaient
 * en même temps et occupaient toutes les connexions SQL de l'ENT (incident du 21/12/2026).</p>
 *
 * <p>Un échec garde l'ancienne valeur et n'est retenté qu'après {@code retryMs} ; un calcul sans réponse au
 * bout de {@code stuckMs} est abandonné (sa réponse tardive est ignorée) et un autre peut partir.</p>
 */
public final class RefreshingValue<T> {

	private final long ttlMs;
	private final long retryMs;
	private final long stuckMs;
	private final LongSupplier clock;

	private final List<Consumer<T>> waiters = new ArrayList<>();
	private T value;
	private long builtAt;
	private long failedAt = Long.MIN_VALUE / 2;
	private boolean building;
	private long buildStarted;
	/** Numéro du calcul en cours : une réponse d'un calcul abandonné ne compte plus. */
	private long generation;
	/** Compte des invalidations : un calcul parti avant la dernière ne rend pas la valeur fraîche. */
	private long invalidations;
	private long invalidationsAtStart;

	public RefreshingValue(final long ttlMs, final long retryMs, final long stuckMs, final LongSupplier clock) {
		this.ttlMs = ttlMs;
		this.retryMs = retryMs;
		this.stuckMs = stuckMs;
		this.clock = clock;
	}

	/** La valeur doit être recalculée à la prochaine demande (elle reste servie d'ici là). */
	public synchronized void invalidate() {
		builtAt = Long.MIN_VALUE / 2;
		failedAt = Long.MIN_VALUE / 2;
		invalidations++;
	}

	/**
	 * Donne la valeur à {@code handler} : tout de suite si on en a une (même périmée), sinon à la fin du calcul,
	 * avec {@code null} s'il a échoué. {@code builder} reçoit le rappel à appeler avec la nouvelle valeur, ou
	 * {@code null} en cas d'échec ; il n'est appelé que si aucun autre calcul n'est en cours.
	 */
	public void get(final Consumer<Consumer<T>> builder, final Consumer<T> handler) {
		final T serve;
		final long started;
		synchronized (this) {
			final long now = clock.getAsLong();
			serve = value;
			if (value != null && now - builtAt < ttlMs) {
				started = -1;
			} else {
				if (value == null) waiters.add(handler);
				final boolean stuck = building && now - buildStarted >= stuckMs;
				if ((!building || stuck) && (value == null || now - failedAt >= retryMs)) {
					building = true;
					buildStarted = now;
					invalidationsAtStart = invalidations;
					started = ++generation;
				} else {
					started = -1;
				}
			}
		}
		if (serve != null) handler.accept(serve);
		if (started < 0) return;
		try {
			builder.accept(result -> complete(started, result));
		} catch (RuntimeException e) {
			complete(started, null);
		}
	}

	private void complete(final long gen, final T result) {
		final List<Consumer<T>> served;
		final T answer;
		synchronized (this) {
			if (gen != generation || !building) return;
			building = false;
			final long now = clock.getAsLong();
			if (result != null) {
				value = result;
				builtAt = invalidationsAtStart == invalidations ? now : Long.MIN_VALUE / 2;
			} else {
				failedAt = now;
			}
			answer = value;
			served = new ArrayList<>(waiters);
			waiters.clear();
		}
		served.forEach(w -> w.accept(answer));
	}

	/** Pour les tests : un calcul est-il en cours ? */
	synchronized boolean building() {
		return building;
	}
}
