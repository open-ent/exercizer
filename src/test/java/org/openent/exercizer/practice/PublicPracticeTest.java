package org.openent.exercizer.practice;

import fr.openent.exercizer.practice.AutomaticCorrection;
import fr.openent.exercizer.practice.PublicCopyData;
import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;
import org.junit.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Random;

import static org.junit.Assert.*;

/**
 * Site public d'entraînement : la correction serveur rend les mêmes notes que celle de l'ENT, et la
 * copie publique d'un grain ne porte aucune réponse attendue.
 */
public class PublicPracticeTest {

	/** Écrit par le test Vitest correctionParity.test.ts, à partir de correction.ts. */
	private static JsonArray cases() throws Exception {
		return new JsonArray(new String(Files.readAllBytes(
				Paths.get("frontend/src/__fixtures__/correction-cases.json")), StandardCharsets.UTF_8));
	}

	@Test
	public void correctionMatchesTheClientCorrection() throws Exception {
		final JsonArray cases = cases();
		assertTrue("jeu de cas vide", cases.size() > 10);
		for (final Object item : cases) {
			final JsonObject c = (JsonObject) item;
			final AutomaticCorrection.Result result = AutomaticCorrection.correct(c.getInteger("type"),
					c.getDouble("max"), c.getJsonObject("reference"), c.getJsonObject("filled"));
			final String name = c.getString("name");
			assertEquals(name, c.getDouble("score"), AutomaticCorrection.formatScore(result.score), 0.0001);
			// JSON côté client : un verdict « ni juste ni faux » (undefined) disparaît.
			final JsonObject verdicts = new JsonObject();
			result.answersJson().forEach(e -> {
				if (e.getValue() != null) verdicts.put(e.getKey(), e.getValue());
			});
			assertEquals(name, c.getJsonObject("answers"), verdicts);
		}
	}

	@Test
	public void publicCopyCarriesNoExpectedAnswer() throws Exception {
		for (final Object item : cases()) {
			final JsonObject c = (JsonObject) item;
			final JsonObject reference = c.getJsonObject("reference").copy()
					.put("answer_explanation_marker", "x");
			final JsonObject grain = new JsonObject().put("id", 1).put("grain_type_id", c.getInteger("type"))
					.put("order_by", 1)
					.put("grain_data", new JsonObject().put("title", "t").put("max_score", c.getValue("max"))
							.put("answer_explanation", "EXPLICATION").put("custom_data", reference).encode());
			final String json = PublicCopyData.grain(grain, new Random(1)).encode();
			for (final String forbidden : new String[]{"correct_answer", "isChecked", "model_answer",
					"answer_explanation", "EXPLICATION"}) {
				assertFalse(c.getString("name") + " laisse passer " + forbidden + " : " + json, json.contains(forbidden));
			}
		}
	}

	@Test
	public void zoneAnswersAreErased() {
		final JsonObject data = new JsonObject()
				.put("zones", new JsonArray().add(new JsonObject().put("id", 0).put("answer", "Lyon")
						.put("options", new JsonArray().add("Lyon").add("Paris").add("Lille"))))
				.put("options", new JsonArray().add("Lyon").add("Paris"))
				.put("htmlContent", "<p>La ville <fill-zone zone-id=\"0\" class=\"ng-isolate-scope\"><text-zone>"
						+ "<span>Lyon</span><input type=\"hidden\" placeholder=\"Lyon\" /></text-zone></fill-zone> "
						+ "est grande. <input placeholder='Lyon'></p>");
		final JsonObject grain = new JsonObject().put("id", 7).put("grain_type_id", AutomaticCorrection.TEXT_TO_FILL)
				.put("grain_data", new JsonObject().put("custom_data", data).encode());
		final JsonObject copy = PublicCopyData.grain(grain, new Random(3))
				.getJsonObject("grain_copy_data").getJsonObject("custom_copy_data");
		assertEquals("", copy.getJsonArray("zones").getJsonObject(0).getString("answer"));
		assertEquals(3, copy.getJsonArray("zones").getJsonObject(0).getJsonArray("options").size());
		final String html = copy.getString("htmlContent");
		assertFalse(html, html.contains("Lyon"));
		assertTrue(html, html.contains("<fill-zone zone-id=\"0\"></fill-zone>"));
	}

	/**
	 * Carte mentale : les étiquettes masquées ne doivent pas voyager, NI dans les zones, NI dans la
	 * carte — c'est ce second endroit qu'on oublie, et il suffit d'un « afficher la source » pour
	 * y lire la réponse.
	 */
	@Test
	public void mindmapCopyHidesHiddenLabels() {
		final String map = "<map name=\"Les accords\" theme=\"prism\" version=\"tango\">"
				+ "<topic central=\"true\" text=\"Les accords\" id=\"1\">"
				+ "<topic position=\"230,0\" order=\"0\" text=\"Dans le groupe nominal\" id=\"2\">"
				+ "<topic position=\"470,0\" order=\"0\" text=\"Le déterminant\" id=\"3\"/>"
				+ "</topic></topic></map>";
		final JsonObject data = new JsonObject()
				.put("mindmap_xml", map)
				.put("answersType", "text")
				.put("zones", new JsonArray().add(new JsonObject().put("id", 3).put("answer", "Le déterminant")));
		final JsonObject grain = new JsonObject().put("id", 14).put("grain_type_id", AutomaticCorrection.MINDMAP)
				.put("grain_data", new JsonObject().put("max_score", 2).put("custom_data", data).encode());
		final JsonObject copy = PublicCopyData.grain(grain, new Random(5))
				.getJsonObject("grain_copy_data").getJsonObject("custom_copy_data");

		assertEquals("", copy.getJsonArray("zones").getJsonObject(0).getString("answer"));
		assertEquals(3, (int) copy.getJsonArray("zones").getJsonObject(0).getInteger("id"));
		final String served = copy.getString("mindmap_xml");
		assertFalse(served, served.contains("Le déterminant"));
		// Le reste de la carte est intact : seule l'étiquette masquée part.
		assertTrue(served, served.contains("Dans le groupe nominal"));
		assertTrue(served, served.contains("id=\"3\""));
	}

	/** Localiser sur une carte : la copie publique porte les noms et la carte, jamais les coordonnées. */
	@Test
	public void geolocateCopyCarriesNamesOnly() {
		final JsonObject data = new JsonObject()
				.put("map", new JsonObject().put("base", "france"))
				.put("km_zero", 200)
				.put("places", new JsonArray()
						.add(new JsonObject().put("id", 0).put("name", "Lyon").put("lon", 4.8357).put("lat", 45.764)));
		final JsonObject grain = new JsonObject().put("id", 15).put("grain_type_id", AutomaticCorrection.GEOLOCATE)
				.put("grain_data", new JsonObject().put("max_score", 2).put("custom_data", data).encode());
		final JsonObject copy = PublicCopyData.grain(grain, new Random(5))
				.getJsonObject("grain_copy_data").getJsonObject("custom_copy_data");

		final String json = copy.encode();
		assertFalse(json, json.contains("4.8357") || json.contains("45.764") || json.contains("\"lon\""));
		assertEquals("Lyon", copy.getJsonArray("places").getJsonObject(0).getString("name"));
		assertEquals("france", copy.getJsonObject("map").getString("base"));
		assertEquals(0, copy.getJsonArray("answers").size());
	}

	/** Le résultat d'un grain de type 15 porte les écarts en km et leur total — rien des vrais lieux. */
	@Test
	public void geolocateResultCarriesDistances() {
		final JsonObject reference = new JsonObject().put("km_zero", 200).put("places", new JsonArray()
				.add(new JsonObject().put("id", 0).put("name", "Paris").put("lon", 2.3522).put("lat", 48.8566))
				.add(new JsonObject().put("id", 1).put("name", "Lyon").put("lon", 4.8357).put("lat", 45.764)));
		final JsonObject filled = new JsonObject().put("answers", new JsonArray()
				.add(new JsonObject().put("id", 1).put("lon", 2.3522).put("lat", 48.8566)));
		final AutomaticCorrection.Result result = AutomaticCorrection.correct(AutomaticCorrection.GEOLOCATE, 4,
				reference, filled);
		final JsonObject json = result.withDistances(new JsonObject());
		assertNull(json.getJsonObject("distances").getValue("0"));
		final double paris_lyon = json.getJsonObject("distances").getDouble("1");
		assertTrue("Paris–Lyon ≈ 392 km : " + paris_lyon, paris_lyon > 388 && paris_lyon < 396);
		assertEquals(200 + paris_lyon, json.getDouble("total_km"), 0.05);
		assertFalse(json.encode(), json.encode().contains("4.8357"));
		assertTrue(AutomaticCorrection.isAutoCorrected(AutomaticCorrection.GEOLOCATE));
		// Les autres types n'en portent pas.
		assertFalse(AutomaticCorrection.correct(AutomaticCorrection.SIMPLE_ANSWER, 1,
				new JsonObject().put("correct_answer", "a"), new JsonObject().put("filled_answer", "a"))
				.withDistances(new JsonObject()).containsKey("total_km"));
	}

	/** Le port Java du masquage rend exactement ce que rend `mindmap.ts#blankMindmapXml`. */
	@Test
	public void mindmapBlankingLeavesOtherTopicsAlone() {
		final String map = "<map><topic central=\"true\" text=\"Racine\" id=\"1\">"
				+ "<topic text=\"A\" id=\"2\"/><topic text=\"B\" id=\"12\"/></topic></map>";
		final String blanked = PublicCopyData.blankMindmapTopics(map,
				java.util.Collections.singletonList(new JsonObject().put("id", 2)));
		assertTrue(blanked, blanked.contains("text=\"B\""));
		assertTrue(blanked, blanked.contains("text=\"Racine\""));
		assertFalse(blanked, blanked.contains("text=\"A\""));
		// Rien à masquer : la carte revient telle quelle.
		assertEquals(map, PublicCopyData.blankMindmapTopics(map, java.util.Collections.<JsonObject>emptyList()));
	}

	@Test
	public void qcmCopyKeepsChoicesOnly() {
		final JsonObject data = new JsonObject().put("multipleAnswers", true).put("correct_answer_list", new JsonArray()
				.add(new JsonObject().put("text", "A").put("isChecked", true))
				.add(new JsonObject().put("text", "B").put("isChecked", false)));
		final JsonObject grain = new JsonObject().put("id", 2).put("grain_type_id", AutomaticCorrection.QCM)
				.put("grain_data", new JsonObject().put("max_score", "1,5").put("custom_data", data).encode());
		final JsonObject copy = PublicCopyData.grain(grain, new Random()).getJsonObject("grain_copy_data");
		assertEquals(1.5, copy.getDouble("max_score"), 0);
		final JsonArray choices = copy.getJsonObject("custom_copy_data").getJsonArray("filled_answer_list");
		assertEquals(new JsonObject().put("text", "A"), choices.getJsonObject(0));
		assertTrue(copy.getJsonObject("custom_copy_data").getBoolean("multipleAnswers"));
	}

	/**
	 * Une mise en ordre rendue sans y toucher ne vaut rien : l'ordre de départ ne laisse aucune
	 * proposition à son rang. Un mélange ordinaire en laissait une en moyenne, et la correction
	 * les comptant, ne rien faire rapportait des points.
	 */
	@Test
	public void orderCopyStartsWithNothingInPlace() {
		final JsonArray expected = new JsonArray();
		for (int rank = 1; rank <= 5; rank++) {
			expected.add(new JsonObject().put("text", "n" + rank).put("order_by", rank));
		}
		final JsonObject data = new JsonObject().put("correct_answer_list", expected);
		final JsonObject grain = new JsonObject().put("id", 3).put("grain_type_id", AutomaticCorrection.ORDER_BY)
				.put("grain_data", new JsonObject().put("max_score", 2).put("custom_data", data).encode());
		for (int seed = 1; seed <= 200; seed++) {
			final JsonObject copy = PublicCopyData.grain(grain, new Random(seed))
					.getJsonObject("grain_copy_data").getJsonObject("custom_copy_data");
			final JsonArray given = copy.getJsonArray("filled_answer_list");
			assertEquals(expected.size(), given.size());
			for (int i = 0; i < given.size(); i++) {
				// Le rang attendu de la proposition posée ici est celui qu'elle portait au départ.
				final String text = given.getJsonObject(i).getString("text");
				assertNotEquals("graine " + seed + " : " + text + " part déjà à sa place",
						"n" + (i + 1), text);
			}
			assertEquals("graine " + seed, 0.0,
					AutomaticCorrection.correct(AutomaticCorrection.ORDER_BY, 2.0, data, copy).score, 0.0001);
		}
	}

	@Test
	public void sanitizeScoreReadsLikeParseFloat() {
		assertEquals(1.5, AutomaticCorrection.sanitizeScore("1,5"), 0);
		assertEquals(2, AutomaticCorrection.sanitizeScore("2 pts"), 0);
		assertEquals(0, AutomaticCorrection.sanitizeScore("abc"), 0);
		assertEquals(0, AutomaticCorrection.sanitizeScore(null), 0);
		assertEquals(0.33, AutomaticCorrection.sanitizeScore(1.0 / 3), 0);
	}
}
