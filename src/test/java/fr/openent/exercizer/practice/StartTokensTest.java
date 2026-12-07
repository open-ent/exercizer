package fr.openent.exercizer.practice;

import org.junit.Test;

import static org.junit.Assert.*;

public class StartTokensTest {

	@Test
	public void measuresFromTheSignedStart() {
		final String token = StartTokens.issue(42, 1_000_000L);
		assertEquals(Integer.valueOf(12), StartTokens.elapsedSeconds(token, 42, 1_012_400L));
		assertEquals(Integer.valueOf(0), StartTokens.elapsedSeconds(token, 42, 1_000_000L));
	}

	@Test
	public void refusesForgedForeignOrStaleTokens() {
		final String token = StartTokens.issue(42, 1_000_000L);
		final String[] parts = token.split("\\.");
		// Avancer le départ pour réduire le temps : la signature ne correspond plus.
		assertNull(StartTokens.elapsedSeconds(parts[0] + ".1012000." + parts[2], 42, 1_012_400L));
		assertNull("jeton d'un autre sujet", StartTokens.elapsedSeconds(token, 43, 1_012_400L));
		assertNull("départ dans le futur", StartTokens.elapsedSeconds(token, 42, 999_000L));
		assertNull("plus de 6 h", StartTokens.elapsedSeconds(token, 42, 1_000_000L + (StartTokens.MAX_SECONDS + 1) * 1000));
		assertNull(StartTokens.elapsedSeconds("n'importe quoi", 42, 1_012_400L));
		assertNull(StartTokens.elapsedSeconds(12, 42, 1_012_400L));
		assertNull(StartTokens.elapsedSeconds(null, 42, 1_012_400L));
	}
}
