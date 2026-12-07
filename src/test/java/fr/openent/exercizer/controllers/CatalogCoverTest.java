package fr.openent.exercizer.controllers;

import io.vertx.core.json.JsonObject;
import org.junit.Test;

import static org.junit.Assert.*;

public class CatalogCoverTest {

	@Test
	public void packSubjectsGetTheirPackVignetteOnly() {
		final JsonObject fromPack = CatalogController.withCover(new JsonObject()
				.put("pack_global_id", "urn:oeip:1.1:resource:ent-scolaire.fr:c3-cartes-france-localiser.exercices-regions-1"));
		assertEquals("/exercizer/public/assets/img/packs/c3-cartes-france-localiser.svg", fromPack.getString("cover"));

		final JsonObject withoutVignette = CatalogController.withCover(new JsonObject()
				.put("pack_global_id", "urn:oeip:1.1:resource:ent-scolaire.fr:pack-sans-vignette.exercices-x"));
		assertFalse("pas d'image cassée", withoutVignette.containsKey("cover"));

		assertFalse(CatalogController.withCover(new JsonObject().put("title", "Sujet d'une enseignante")).containsKey("cover"));
	}
}
