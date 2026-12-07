import { Alert, Button, Checkbox, EmptyScreen, LoadingScreen, Modal, SearchBar } from '@open-ent/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import illuExercizer from '@images/emptyscreen/illu-exercizer.svg';
import { getPseudoModeration, removePseudo, unbanPseudo } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';

/**
 * Modération des pseudos du site public d'entraînement (sql/054-055), pour les modérateurs du
 * catalogue : chercher un pseudo, le retirer (son auteur redevient « Anonyme » et en est prévenu dans
 * « Mes résultats »), l'interdire pour qu'il ne puisse plus être repris, lever une interdiction, relire
 * les dernières décisions.
 *
 * Le site est ouvert à tous et fréquenté par des mineurs : l'identité de l'auteur d'un pseudo n'est
 * jamais montrée, ici non plus. Le pseudo, unique, sert de clé.
 */
export function PseudoModerationButton() {
  const { t } = useTranslation(['exercizer', 'common']);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button color="tertiary" variant="outline" onClick={() => setOpen(true)} data-testid="pseudo-moderation-open">
        {t('exercizer.catalog.pseudos.open', { defaultValue: 'Pseudos du site public' })}
      </Button>
      {open && <PseudoModerationDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function PseudoModerationDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation(['exercizer', 'common']);
  const id = useId();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [ban, setBan] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const PAGE = 50;
  const data = useQuery({
    queryKey: ['exercizer', 'catalog', 'pseudos', q, page],
    queryFn: () => getPseudoModeration(q, page * PAGE),
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['exercizer', 'catalog', 'pseudos'] });
  const remove = useMutation({
    mutationFn: ({ pseudo, ban: andBan }: { pseudo: string; ban: boolean }) => removePseudo(pseudo, andBan),
    onSuccess: (result) => {
      setConfirming(null);
      setDone(
        result.banned
          ? t('exercizer.catalog.pseudos.done.ban', { defaultValue: '« [[pseudo]] » est retiré et interdit.', pseudo: result.pseudo })
          : t('exercizer.catalog.pseudos.done.remove', { defaultValue: '« [[pseudo]] » est retiré.', pseudo: result.pseudo }),
      );
      refresh();
    },
  });
  const unban = useMutation({
    mutationFn: unbanPseudo,
    onSuccess: (_, pseudo) => {
      setDone(t('exercizer.catalog.pseudos.done.unban', { defaultValue: '« [[pseudo]] » peut de nouveau être choisi.', pseudo }));
      refresh();
    },
  });
  const date = (value: string) => new Date(value).toLocaleDateString(i18n.language);
  const actions = {
    remove: t('exercizer.catalog.pseudos.action.remove', { defaultValue: 'retiré' }),
    ban: t('exercizer.catalog.pseudos.action.ban', { defaultValue: 'retiré et interdit' }),
    unban: t('exercizer.catalog.pseudos.action.unban', { defaultValue: 'interdiction levée' }),
  };
  const total = data.data?.total ?? 0;

  return (
    <Modal id={id} isOpen onModalClose={onClose} size="lg" scrollable>
      <Modal.Header onModalClose={onClose}>
        {t('exercizer.catalog.pseudos.title', { defaultValue: 'Pseudos du site public' })}
      </Modal.Header>
      <Modal.Body>
        <p className="text-muted">
          {t('exercizer.catalog.pseudos.help', {
            defaultValue:
              "Les pseudos sous lesquels les joueurs paraissent dans les classements du site public d'exercices. Retirer un pseudo rend son auteur « Anonyme » et l'en avertit ; l'interdire empêche qu'il soit repris, par lui ou par un autre. L'identité des joueurs n'est jamais montrée.",
          })}
        </p>
        <div className="mb-16" style={{ maxWidth: 360 }}>
          <SearchBar
            isVariant
            placeholder={t('exercizer.catalog.pseudos.search', { defaultValue: 'Chercher un pseudo' })}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(0);
            }}
          />
        </div>
        {done && (
          <Alert type="success" className="mb-16" isDismissible onClose={() => setDone(null)}>
            <span data-testid="pseudo-moderation-done">{done}</span>
          </Alert>
        )}
        {(data.isError || remove.isError || unban.isError) && (
          <Alert type="danger" className="mb-16">
            {t('exercizer.error')}
          </Alert>
        )}
        {data.isLoading ? (
          <LoadingScreen position={false} />
        ) : !data.data?.pseudos.length ? (
          <EmptyScreen
            imageSrc={illuExercizer}
            text={t('exercizer.catalog.pseudos.empty', { defaultValue: 'Aucun pseudo.' })}
            size={140}
          />
        ) : (
          <table className="table table-sm align-middle" data-testid="pseudo-moderation-list">
            <caption className="text-muted small" style={{ captionSide: 'top' }}>
              {t('exercizer.catalog.pseudos.count', { defaultValue: '[[count]] pseudo(s)', count: total })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('exercizer.catalog.pseudos.pseudo', { defaultValue: 'Pseudo' })}</th>
                <th scope="col">{t('exercizer.catalog.pseudos.since', { defaultValue: 'Choisi le' })}</th>
                <th scope="col">{t('exercizer.catalog.pseudos.exercises', { defaultValue: 'Exercices classés' })}</th>
                <th scope="col">
                  <span className="visually-hidden">{t('exercizer.actions', { defaultValue: 'Actions' })}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.data.pseudos.map((row) => (
                <tr key={row.pseudo} data-testid="pseudo-moderation-row">
                  <td>
                    <strong>{row.pseudo}</strong>
                  </td>
                  <td>{date(row.modified)}</td>
                  <td>{row.exercises}</td>
                  <td className="text-end">
                    <Button
                      size="sm"
                      color="danger"
                      variant="outline"
                      aria-label={t('exercizer.catalog.pseudos.removeOne', { defaultValue: 'Retirer « [[pseudo]] »', pseudo: row.pseudo })}
                      onClick={() => {
                        setBan(false);
                        setConfirming(row.pseudo);
                      }}
                    >
                      {t('exercizer.catalog.pseudos.remove', { defaultValue: 'Retirer' })}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {total > PAGE && (
          <div className="d-flex gap-8 align-items-center justify-content-end mb-16">
            <Button size="sm" color="tertiary" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
              {t('exercizer.previous')}
            </Button>
            <span className="small text-muted">
              {page + 1} / {Math.ceil(total / PAGE)}
            </span>
            <Button
              size="sm"
              color="tertiary"
              variant="ghost"
              disabled={(page + 1) * PAGE >= total}
              onClick={() => setPage(page + 1)}
            >
              {t('exercizer.next')}
            </Button>
          </div>
        )}

        <h3 className="h6 mt-24">{t('exercizer.catalog.pseudos.banned', { defaultValue: 'Pseudos interdits' })}</h3>
        {!data.data?.banned.length ? (
          <p className="small text-muted">{t('exercizer.catalog.pseudos.banned.none', { defaultValue: 'Aucun.' })}</p>
        ) : (
          <ul className="list-unstyled d-flex flex-column gap-8" data-testid="pseudo-moderation-banned">
            {data.data.banned.map((row) => (
              <li key={row.pseudo} className="d-flex flex-wrap align-items-center gap-8">
                <strong className="flex-fill">{row.pseudo}</strong>
                <span className="small text-muted">
                  {row.banned_by_name} · {date(row.created)}
                </span>
                <Button
                  size="sm"
                  color="tertiary"
                  variant="outline"
                  disabled={unban.isPending}
                  aria-label={t('exercizer.catalog.pseudos.unbanOne', { defaultValue: 'Autoriser de nouveau « [[pseudo]] »', pseudo: row.pseudo })}
                  onClick={() => unban.mutate(row.pseudo)}
                >
                  {t('exercizer.catalog.pseudos.unban', { defaultValue: 'Autoriser de nouveau' })}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {!!data.data?.log.length && (
          <>
            <h3 className="h6 mt-24">{t('exercizer.catalog.pseudos.log', { defaultValue: 'Dernières décisions' })}</h3>
            <ul className="small text-muted ps-16" data-testid="pseudo-moderation-log">
              {data.data.log.map((row, index) => (
                <li key={index}>
                  {date(row.created)} — « {row.pseudo} » {actions[row.action]} {row.moderator_name ? `(${row.moderator_name})` : ''}
                </li>
              ))}
            </ul>
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button color="primary" variant="outline" onClick={onClose}>
          {t('exercizer.close')}
        </Button>
      </Modal.Footer>

      {confirming && (
        <ConfirmModal
          title={t('exercizer.catalog.pseudos.confirm.title', { defaultValue: 'Retirer ce pseudo' })}
          confirmLabel={t('exercizer.catalog.pseudos.remove', { defaultValue: 'Retirer' })}
          isLoading={remove.isPending}
          onClose={() => setConfirming(null)}
          onConfirm={() => remove.mutate({ pseudo: confirming, ban })}
        >
          <p>
            {t('exercizer.catalog.pseudos.confirm.text', {
              defaultValue: "« [[pseudo]] » ne paraîtra plus dans les classements : son auteur y redeviendra « Anonyme » et en sera averti.",
              pseudo: confirming,
            })}
          </p>
          <Checkbox
            label={t('exercizer.catalog.pseudos.confirm.ban', {
              defaultValue: "L'interdire aussi : personne ne pourra plus le choisir.",
            })}
            checked={ban}
            onChange={(event) => setBan(event.target.checked)}
          />
        </ConfirmModal>
      )}
    </Modal>
  );
}
