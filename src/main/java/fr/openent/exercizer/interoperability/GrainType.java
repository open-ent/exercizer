package fr.openent.exercizer.interoperability;

/**
 * Les types de grains d'exercizer, tels que les sème {@code sql/002-exercizer.sql}.
 *
 * Les identifiants sont des constantes de base de données : ils ne se devinent pas et ne se
 * renumérotent pas.
 */
public final class GrainType {

    /** Énoncé sans réponse attendue. Son texte vit dans {@code custom_data.statement}. */
    public static final long STATEMENT = 3L;
    /** Réponse simple : une seule réponse attendue, saisie libre. */
    public static final long SIMPLE_ANSWER = 4L;
    /** Réponse ouverte : rédaction, non corrigée automatiquement. */
    public static final long OPEN_ANSWER = 5L;
    /** Réponses multiples : plusieurs saisies libres attendues. */
    public static final long MULTIPLE_ANSWERS = 6L;
    /** QCM. */
    public static final long QCM = 7L;
    /** Association de paires. */
    public static final long ASSOCIATION = 8L;
    /** Mise en ordre. */
    public static final long ORDER_BY = 9L;
    /** Texte à trous. */
    public static final long TEXT_TO_FILL = 10L;
    /** Zones de texte sur une image : {@code custom_data._guideImage} + {@code zones}. */
    public static final long AREA_SELECT = 11L;
    /** Zones d'images sur une image : chaque zone attend l'adresse d'une vignette. */
    public static final long AREA_SELECT_IMAGE = 12L;
    /** Module SCORM déposé : du contenu exécutable, qui ne voyage pas sans son paquet. */
    public static final long SCORM = 13L;
    /**
     * Carte mentale à compléter : {@code custom_data.mindmap_xml} (format Wisemapping) et les
     * étiquettes masquées dans {@code zones}, comme un texte à trous.
     */
    public static final long MINDMAP = 14L;
    /**
     * Localiser sur une carte : {@code custom_data.map} (fond livré ou cadre lon/lat d'une image
     * {@code _guideImage}), les lieux attendus {@code places} et {@code km_zero}.
     */
    public static final long GEOLOCATE = 15L;

    private GrainType() {
    }
}
