package fr.openent.exercizer.usage;

import io.vertx.core.json.JsonArray;
import io.vertx.core.json.JsonObject;

/**
 * Une ventilation de la consommation des exercices en CSV, pour un tableur français : séparateur
 * point-virgule, UTF-8 avec BOM (sinon Excel lit les accents de travers), pourcentages entiers.
 */
public final class UsageCsv {

	static final String[][] COLUMNS = {
			{"key", "Clé"},
			{"label", "Libellé"},
			{"uai", "UAI"},
			{"pack", "Pack"},
			{"catalog_copies", "Reprises du catalogue"},
			{"distributions", "Distributions"},
			{"pupils_assigned", "Élèves destinataires"},
			{"copies_submitted", "Copies rendues"},
			{"practice_starts", "Exercices ouverts (site public)"},
			{"practice_completed", "Exercices terminés (site public)"},
			{"practice_anonymous", "dont visiteurs anonymes"},
			{"learners", "Apprenants distincts"},
			{"teachers", "Enseignants distincts"},
			{"success_rate", "Réussite moyenne (%)"},
	};

	private UsageCsv() {
	}

	public static String write(final JsonArray rows) {
		final StringBuilder csv = new StringBuilder("﻿");
		for (int i = 0; i < COLUMNS.length; i++) {
			if (i > 0) csv.append(';');
			csv.append(cell(COLUMNS[i][1]));
		}
		csv.append("\r\n");
		for (final Object r : rows) {
			final JsonObject row = (JsonObject) r;
			for (int i = 0; i < COLUMNS.length; i++) {
				if (i > 0) csv.append(';');
				final Object value = row.getValue(COLUMNS[i][0]);
				if ("success_rate".equals(COLUMNS[i][0])) {
					csv.append(value instanceof Number ? String.valueOf(Math.round(((Number) value).doubleValue() * 100)) : "");
				} else {
					csv.append(cell(value == null ? "" : String.valueOf(value)));
				}
			}
			csv.append("\r\n");
		}
		return csv.toString();
	}

	/** Entre guillemets si besoin ; une formule (=, +, -, @ en tête) est neutralisée. */
	static String cell(final String value) {
		String v = value;
		if (!v.isEmpty() && "=+-@".indexOf(v.charAt(0)) >= 0 && !v.matches("-?\\d+(\\.\\d+)?")) {
			v = "'" + v;
		}
		if (v.contains(";") || v.contains("\"") || v.contains("\n") || v.contains("\r")) {
			return "\"" + v.replace("\"", "\"\"") + "\"";
		}
		return v;
	}
}
