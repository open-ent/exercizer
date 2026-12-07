package fr.openent.exercizer.practice;

import org.junit.Test;

import static org.junit.Assert.*;

public class PseudonymsTest {

	@Test
	public void acceptsOrdinaryPseudos() {
		for (final String ok : new String[]{"Léa", "Super Lynx", "renard_bleu", "Zoé-42", "Ölçü", "abc"}) {
			assertNull(ok, Pseudonyms.problem(ok));
		}
		assertNull("les espaces de bord sont retirés", Pseudonyms.problem("  Hibou  "));
	}

	@Test
	public void refusesBadShapes() {
		assertEquals("exercizer.practice.pseudo.length", Pseudonyms.problem("ab"));
		assertEquals("exercizer.practice.pseudo.length", Pseudonyms.problem("abcdefghijklmnopqrstu"));
		assertEquals("exercizer.practice.pseudo.length", Pseudonyms.problem(null));
		assertEquals("exercizer.practice.pseudo.shape", Pseudonyms.problem("léa@ent.fr"));
		assertEquals("exercizer.practice.pseudo.shape", Pseudonyms.problem("-Léa"));
		assertEquals("exercizer.practice.pseudo.shape", Pseudonyms.problem("Léa  B"));
		assertEquals("exercizer.practice.pseudo.shape", Pseudonyms.problem("<b>x</b>"));
	}

	@Test
	public void refusesInsultsAndImpersonation() {
		for (final String bad : new String[]{"Admin", "Le Modérateur", "Open-ENT", "m3rde", "Pu7ain du 13", "FDP", "T G", "Nique"}) {
			assertEquals(bad, "exercizer.practice.pseudo.refused", Pseudonyms.problem(bad));
		}
		// Une racine courte ou ambigüe n'est refusée que seule : les prénoms et mots qui la contiennent passent.
		for (final String ok : new String[]{"Tigre", "Pdg du rap", "Monique", "Dominique", "Député", "Violette", "Dickens"}) {
			assertNull(ok, Pseudonyms.problem(ok));
		}
	}
}
