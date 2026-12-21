package fr.openent.exercizer.practice;

import org.junit.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;

import static org.junit.Assert.*;

public class RefreshingValueTest {

	private final AtomicLong now = new AtomicLong(1_000_000L);
	private final RefreshingValue<String> cache = new RefreshingValue<>(300, 30, 1000, now::get);
	/** Les calculs lancés, dans l'ordre : chacun attend qu'on lui donne sa valeur. */
	private final List<Consumer<String>> builds = new ArrayList<>();
	private final List<String> served = new ArrayList<>();

	private void request() {
		cache.get(builds::add, served::add);
	}

	@Test
	public void premiereDemandeAttendUnSeulCalcul() {
		for (int i = 0; i < 50; i++) request();
		assertEquals(1, builds.size());
		assertTrue(served.isEmpty());
		builds.get(0).accept("v1");
		assertEquals(50, served.size());
		assertTrue(served.stream().allMatch("v1"::equals));
	}

	@Test
	public void valeurFraicheServieSansCalcul() {
		request();
		builds.get(0).accept("v1");
		now.addAndGet(299);
		request();
		assertEquals(1, builds.size());
		assertEquals("v1", served.get(1));
	}

	@Test
	public void valeurPerimeeServieEtUnSeulRecalcul() {
		request();
		builds.get(0).accept("v1");
		now.addAndGet(301);
		for (int i = 0; i < 50; i++) request();
		assertEquals("un seul recalcul pour 50 demandes", 2, builds.size());
		assertEquals("personne n'attend : l'ancienne valeur est servie", 51, served.size());
		builds.get(1).accept("v2");
		assertEquals(51, served.size());
		request();
		assertEquals("v2", served.get(51));
		assertEquals(2, builds.size());
	}

	@Test
	public void echecGardeLAncienneValeurEtAttendAvantDeRetenter() {
		request();
		builds.get(0).accept("v1");
		now.addAndGet(301);
		request();
		builds.get(1).accept(null);
		now.addAndGet(10);
		request();
		assertEquals("pas de nouvel essai avant 30 ms", 2, builds.size());
		assertEquals("v1", served.get(2));
		now.addAndGet(25);
		request();
		assertEquals(3, builds.size());
	}

	@Test
	public void premierCalculEnEchecRepondNullEtUnNouveauPeutPartir() {
		request();
		request();
		builds.get(0).accept(null);
		assertEquals(2, served.size());
		assertNull(served.get(0));
		request();
		assertEquals("sans valeur à servir, on retente tout de suite", 2, builds.size());
	}

	@Test
	public void calculBloqueAbandonneEtReponseTardiveIgnoree() {
		request();
		builds.get(0).accept("v1");
		now.addAndGet(301);
		request();
		now.addAndGet(500);
		request();
		assertEquals("encore en cours, pas de second calcul", 2, builds.size());
		now.addAndGet(600);
		request();
		assertEquals("au-delà de 1000 ms, un autre part", 3, builds.size());
		builds.get(1).accept("tardif");
		builds.get(2).accept("v3");
		request();
		assertEquals("v3", served.get(served.size() - 1));
	}

	@Test
	public void invalidationPendantUnCalculLeLaissePerime() {
		request();
		builds.get(0).accept("v1");
		cache.invalidate();
		request();
		assertEquals(2, builds.size());
		cache.invalidate();
		builds.get(1).accept("v2");
		request();
		assertEquals("le calcul était parti avant l'invalidation : on en relance un", 3, builds.size());
		assertEquals("v2", served.get(served.size() - 1));
	}

	@Test
	public void exceptionDuCalculNeBloquePasLeCache() {
		cache.get(done -> { throw new IllegalStateException("boum"); }, served::add);
		assertNull(served.get(0));
		request();
		assertEquals(1, builds.size());
	}
}
