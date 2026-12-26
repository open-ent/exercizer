package fr.openent.exercizer.usage;

import io.vertx.core.json.JsonArray;
import org.junit.Test;

import java.util.*;

import static org.junit.Assert.*;

public class UsageScopeTest {

	private static Map<String, List<String>> functions(final Object... codeAndScope) {
		final Map<String, List<String>> map = new HashMap<>();
		for (int i = 0; i < codeAndScope.length; i += 2) {
			map.put((String) codeAndScope[i], Arrays.asList((String[]) codeAndScope[i + 1]));
		}
		return map;
	}

	@Test
	public void unSuperAdministrateurVoitTout() {
		final UsageScope scope = UsageScope.from(functions("SUPER_ADMIN", new String[]{}), "PERSEDUCNAT");
		assertTrue(scope.allowed());
		assertTrue(scope.all());
		assertNull(scope.restrict(null));
		assertEquals(Collections.singletonList("A"), scope.restrict(Collections.singletonList("A")));
	}

	@Test
	public void leTypeSuperAdminSuffit() {
		assertTrue(UsageScope.from(new HashMap<>(), "SUPERADMIN").all());
	}

	@Test
	public void unAdmlEstRestreintASonPerimetre() {
		final UsageScope scope = UsageScope.from(functions("ADMIN_LOCAL", new String[]{"A", "B"}), "Personnel");
		assertTrue(scope.allowed());
		assertFalse(scope.all());
		assertEquals(Arrays.asList("A", "B"), scope.restrict(null));
		assertEquals(Collections.singletonList("A"), scope.restrict(Arrays.asList("A", "Z")));
		// Demande entièrement hors périmètre : rien, jamais tout.
		assertTrue(scope.restrict(Collections.singletonList("Z")).isEmpty());
	}

	@Test
	public void collectiviteEtInspectionCumulentLeursPerimetres() {
		final UsageScope scope = UsageScope.from(functions("ADMIN_COLLECTIVITE", new String[]{"A"},
				"ADMIN_INSPECTION", new String[]{"B"}), "Personnel");
		assertEquals(new TreeSet<>(Arrays.asList("A", "B")), scope.structures());
	}

	@Test
	public void unEnseignantNOuvreRien() {
		assertFalse(UsageScope.from(new HashMap<>(), "Teacher").allowed());
		assertFalse(UsageScope.from(functions("ADMIN_DOCUMENTALISTE", new String[]{"A"}), "Personnel").allowed());
		assertFalse(UsageScope.of(null).allowed());
	}

	@Test
	public void lesFiltresSontParametres() {
		final Map<String, String> params = new HashMap<>();
		params.put("from", "2026-09-01");
		params.put("to", "2026-12-31");
		params.put("pack", "x'; DROP TABLE y; --");
		params.put("structures", "A,Z");
		params.put("source", "nimporte");
		final UsageQuery.Filters f = UsageQuery.Filters.parse(params,
				UsageScope.from(functions("ADMIN_LOCAL", new String[]{"A"}), "Personnel"));
		final UsageQuery.Built q = UsageQuery.breakdown(f, UsageQuery.Dimension.structure, null, null);
		assertFalse(q.sql.contains("DROP"));
		assertEquals(new JsonArray().add("2026-09-01").add("2026-12-31").add("A").add("x'; DROP TABLE y; --").add("A"), q.values);
		assertTrue(q.sql.contains("st = ANY("));
	}

	@Test
	public void leResumeAlterneSesParametresDansLOrdre() {
		final UsageQuery.Filters f = UsageQuery.Filters.parse(Collections.singletonMap("level", "CE1"),
				UsageScope.from(functions("ADMIN_LOCAL", new String[]{"A"}), "Personnel"));
		final UsageQuery.Built q = UsageQuery.summary(f);
		assertEquals(q.sql.chars().filter(c -> c == '?').count(), q.values.size());
		assertEquals("A", q.values.getString(2));
		assertEquals("CE1", q.values.getString(3));
	}

	@Test
	public void lesAnonymesNeSontVusQueDuSuperAdministrateurSansFiltre() {
		final UsageQuery.Built all = UsageQuery.summary(UsageQuery.Filters.parse(new HashMap<>(),
				UsageScope.from(functions("SUPER_ADMIN", new String[]{}), null)));
		assertFalse(all.sql.contains("'anonymous'") && all.sql.contains("IS DISTINCT FROM 'anonymous'"));
		final UsageQuery.Built adml = UsageQuery.summary(UsageQuery.Filters.parse(new HashMap<>(),
				UsageScope.from(functions("ADMIN_LOCAL", new String[]{"A"}), null)));
		assertTrue(adml.sql.contains("structure_ids &&"));
	}

	@Test
	public void leCsvNeutraliseLesFormules() {
		assertEquals("'=1+1", UsageCsv.cell("=1+1"));
		assertEquals("\"a;b\"", UsageCsv.cell("a;b"));
		assertEquals("-3", UsageCsv.cell("-3"));
	}
}
