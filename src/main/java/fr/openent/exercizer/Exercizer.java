/*
 * Copyright © Région Nord Pas de Calais-Picardie.
 *
 * This file is part of OPEN ENT NG. OPEN ENT NG is a versatile ENT Project based on the JVM and ENT Core Project.
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation (version 3 of the License).
 *
 * For the sake of explanation, any module that communicate over native
 * Web protocols, such as HTTP, with OPEN ENT NG is outside the scope of this
 * license and could be license under its own terms. This is merely considered
 * normal use of OPEN ENT NG, and does not fall under the heading of "covered work".
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
 */

package fr.openent.exercizer;

import fr.openent.exercizer.controllers.*;
import fr.openent.exercizer.cron.ScheduledNotification;
import fr.openent.exercizer.events.ExercizerRepositoryEvents;
import fr.openent.exercizer.explorer.ExercizerExplorerPlugin;
import fr.openent.exercizer.services.impl.ExercizerStorage;
import fr.openent.exercizer.services.impl.SubjectScheduledServiceSqlImpl;
import fr.wseduc.cron.CronTrigger;
import fr.wseduc.webutils.Server;
import io.vertx.core.Future;
import io.vertx.core.Promise;
import io.vertx.core.http.HttpServerOptions;
import io.vertx.core.json.JsonObject;
import org.entcore.common.explorer.IExplorerPluginClient;
import org.entcore.common.explorer.impl.ExplorerRepositoryEvents;
import org.entcore.common.http.BaseServer;
import org.entcore.common.notification.TimelineHelper;
import org.entcore.common.service.impl.SqlCrudService;
import org.entcore.common.share.impl.SqlShareService;
import fr.openent.exercizer.usage.UsageResolver;
import org.entcore.common.sql.SqlConf;
import org.entcore.common.sql.SqlConfs;
import org.entcore.common.storage.Storage;
import org.entcore.common.storage.StorageFactory;
import io.vertx.core.eventbus.EventBus;

import java.text.ParseException;
import java.util.HashMap;
import java.util.Map;


public class Exercizer extends BaseServer {
    public static final String APPLICATION = "exercizer";
    public static final String SUBJECT_TYPE = "subject";
    public static final String SUBJECT_TABLE = "exercizer.subject";
    public static final String FOLDER_TABLE = "exercizer.folder";
    public static final String GRAIN_TABLE = "exercizer.grain";
    public static final String USER_TABLE = "exercizer.users";
    private ExercizerExplorerPlugin plugin;

    @Override
    public void start(Promise<Void> startPromise) throws Exception {
        final Promise<Void> promise = Promise.promise();
        super.start(promise);
        promise.future()
		        .compose(init -> StorageFactory.build(vertx, config))
                .compose(this::initExercizer)
		        .onComplete(startPromise);
    }

    public Future<Void> initExercizer(StorageFactory storageFactory) {
        //init plugin
        return ExercizerExplorerPlugin.create(securedActions).compose(p -> {
            plugin = p;
            plugin.start();
            //init controllers
            final EventBus eb = getEventBus(vertx);

            final String exportPath = config
                    .getString("export-path", System.getProperty("java.io.tmpdir"));

            final Storage storage = storageFactory.getStorage();
            final IExplorerPluginClient mainClient = IExplorerPluginClient.withBus(vertx, Exercizer.APPLICATION, Exercizer.SUBJECT_TYPE);
            final Map<String, IExplorerPluginClient> pluginClientPerCollection = new HashMap<>();
            pluginClientPerCollection.put(Exercizer.SUBJECT_TYPE, mainClient);
            setRepositoryEvents(new ExplorerRepositoryEvents(new ExercizerRepositoryEvents(securedActions, "exercizer.manager", vertx, storage), pluginClientPerCollection, mainClient));

            SqlConf folderConf = SqlConfs.createConf(FolderController.class.getName());
            folderConf.setSchema("exercizer");
            folderConf.setTable("folder");

            SqlConf subjectConf = SqlConfs.createConf(SubjectController.class.getName());
            subjectConf.setSchema("exercizer");
            subjectConf.setTable("subject");
            subjectConf.setShareTable("subject_shares");

            SubjectController subjectController = new SubjectController(storage, plugin, vertx, config);
            subjectController.setShareService(plugin.createShareService(eb));
            subjectController.setCrudService(new SqlCrudService("exercizer", "subject"));

            // Sections d'un sujet : le :id des routes est celui du SUJET, droits de partage du sujet.
            SqlConf sectionConf = SqlConfs.createConf(SectionController.class.getName());
            sectionConf.setSchema("exercizer");
            sectionConf.setTable("subject");
            sectionConf.setShareTable("subject_shares");

            // Catalogue : les routes /subject/:id/… (classement, publication) visent un sujet de l'usager.
            SqlConf catalogConf = SqlConfs.createConf(CatalogController.class.getName());
            catalogConf.setSchema("exercizer");
            catalogConf.setTable("subject");
            catalogConf.setShareTable("subject_shares");

            SqlConf subjectScheduledConf = SqlConfs.createConf(SubjectScheduledController.class.getName());
            subjectScheduledConf.setSchema("exercizer");
            subjectScheduledConf.setTable("subject");
            subjectScheduledConf.setShareTable("subject_shares");

            SqlConf grainScheduledConf = SqlConfs.createConf(GrainScheduledController.class.getName());
            grainScheduledConf.setSchema("exercizer");
            grainScheduledConf.setTable("subject");
            grainScheduledConf.setShareTable("subject_shares");

            SqlConf subjectCopyConf = SqlConfs.createConf(SubjectCopyController.class.getName());
            subjectCopyConf.setSchema("exercizer");
            subjectCopyConf.setTable("subject_scheduled");

            // « Parcours » (nom fonctionnel) / subject_sequence (nom technique), cf.
            // SPEC-PARCOURS-multi-sequences.md. Partage entre enseignants sur le même modèle que subject
            // (ShareAndOwner + subject_sequence_shares), mais sans passer par l'ExercizerExplorerPlugin :
            // l'indexation moteur de recherche du Parcours est explicitement hors périmètre (spec §7-pt.10).
            SqlConf subjectSequenceConf = SqlConfs.createConf(SubjectSequenceController.class.getName());
            subjectSequenceConf.setSchema("exercizer");
            subjectSequenceConf.setTable("subject_sequence");
            subjectSequenceConf.setShareTable("subject_sequence_shares");

            // Même table/shareTable que ci-dessus (le paramètre :id des routes de planification est
            // l'id du Parcours modèle, pas de l'instance affectée) : mirrore subjectScheduledConf/
            // grainScheduledConf, qui pointent eux aussi vers la table "subject" du modèle.
            SqlConf subjectSequenceScheduledConf = SqlConfs.createConf(SubjectSequenceScheduledController.class.getName());
            subjectSequenceScheduledConf.setSchema("exercizer");
            subjectSequenceScheduledConf.setTable("subject_sequence");
            subjectSequenceScheduledConf.setShareTable("subject_sequence_shares");

            SubjectSequenceController subjectSequenceController = new SubjectSequenceController();
            subjectSequenceController.setShareService(new SqlShareService("exercizer", "subject_sequence_shares", eb, securedActions, null));
            subjectSequenceController.setCrudService(new SqlCrudService("exercizer", "subject_sequence"));

            addController(new ScormController(vertx, storage, config));
            addController(new ExercizerController());
            addController(new FolderController(plugin));
            addController(subjectController);
            addController(new GrainTypeController());
            addController(new SectionController());
            addController(new CatalogController());
            addController(new UsageController());
            // Site public d'entraînement : routes toujours déclarées, mais 404 tant que
            // public-catalog.enabled n'est pas vrai dans la configuration (éteint par défaut).
            fr.openent.exercizer.services.impl.PracticeServiceSqlImpl.configure(config.getJsonObject("public-catalog"));
            addController(new PublicCatalogController(storage));
            // Création assistée en arrière-plan : le brouillon est demandé à l'IA du dashboard.
            final AiDashboard aiDashboard = new AiDashboard(vertx, config);
            addController(new AssistedGenerationController(aiDashboard));
            // Correction par l'IA : note et commentaire PROPOSÉS sur les réponses rédigées d'une copie.
            addController(new AiCorrectionController(aiDashboard));
            // Packs pédagogiques : sujets communs installés et ouverts par le module d'interopérabilité.
            vertx.eventBus().consumer(fr.openent.exercizer.packs.PackBusHandler.ADDRESS,
                    new fr.openent.exercizer.packs.PackBusHandler());
            final SubjectScheduledController subjectScheduledController = new SubjectScheduledController(storage);
            addController(subjectScheduledController);
            addController(new GrainScheduledController());
            addController(new SubjectCopyController(plugin, vertx.fileSystem(), storage, exportPath));
            addController(new SubjectLessonLevelController());
            addController(new SubjectLessonTypeController());
            addController(new SubjectTagController());
            addController(subjectSequenceController);
            addController(new SubjectSequenceScheduledController(storage));

            // D3 - pilotage actif en direct : WebSocket applicatif dédié, sur le modèle de
            // collaborative-wall (WallWebSocketController), avec son propre port. Optionnel : si le bloc
            // "real-time" est absent de la config, la fonctionnalité de pilotage reste utilisable via les
            // routes REST, seule la diffusion en direct aux navigateurs connectés est indisponible
            // (mêmes routes REST, pas de régression pour les instances non reconfigurées).
            final JsonObject rtConfig = config.getJsonObject("real-time");
            if (rtConfig == null) {
                log.info("[Exercizer] no 'real-time' config : pilotage websocket disabled, REST routes only.");
            } else {
                final PilotageWebSocketController pilotageWebSocketController =
                        new PilotageWebSocketController(vertx, new SubjectScheduledServiceSqlImpl());
                subjectScheduledController.setPilotageWebSocketController(pilotageWebSocketController);
                final int port = rtConfig.getInteger("port");
                final HttpServerOptions options = new HttpServerOptions().setMaxWebSocketFrameSize(1024 * 1024);
                vertx.createHttpServer(options)
                        .webSocketHandler(pilotageWebSocketController)
                        .listen(port, asyncResult -> {
                            if (asyncResult.succeeded()) {
                                log.info("[Exercizer] pilotage websocket server listening on port " + port);
                            } else {
                                log.error("[Exercizer] cannot start pilotage websocket server", asyncResult.cause());
                            }
                        });
            }

            final String notifyCron = config.getString("scheduledNotificationCron", "0 0 4 * * ?");
            final TimelineHelper timelineHelper = new TimelineHelper(vertx, vertx.eventBus(), config);
            final String pathPrefix = Server.getPathPrefix(config);
            final ScheduledNotification scheduledNotification = new ScheduledNotification(timelineHelper, pathPrefix);
            // Enable notification task to be triggered via API
            addController(new TaskController(scheduledNotification));
            // Schedule notification task from cron expression
            try {
                new CronTrigger(vertx, notifyCron).schedule(scheduledNotification);
            } catch (ParseException e) {
                log.fatal("[Exercizer] Invalid cron expression.", e);
                vertx.close();
            }
            // Journal d'usage (sql/058) : profil et établissements des acteurs, effacement à 13 mois.
            new UsageResolver(vertx).schedule(config.getLong("usage-resolver-period-seconds", 300L));
            return Future.succeededFuture();
        });
    }

    @Override
    public void stop() throws Exception {
        super.stop();
        if(plugin != null){
            plugin.stop();
        }
    }
}
