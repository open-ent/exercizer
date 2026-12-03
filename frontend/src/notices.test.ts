import { describe, expect, it } from 'vitest';

import {
  diaryHomeworkBodies,
  matchClasses,
  noticeDescription,
  reportHasProblem,
  schoolbookBody,
} from './notices';

const classes = [
  { id: 'c-cm1', name: 'CM1' },
  { id: 'c-cm1a', name: 'CM1 A' },
  { id: 'c-6b', name: '6EME B' },
  { id: 'g-latin', name: 'Latin 5e' },
];

describe('matchClasses', () => {
  it('rapproche un groupe de partage de sa classe, au nom le plus long', () => {
    expect(matchClasses(['CM1 A - Élèves'], classes)).toEqual(['c-cm1a']);
  });

  it('accepte le nom exact, le tiret collé et les accents ou la casse', () => {
    expect(matchClasses(['latin 5E', '6EME B-Élèves'], classes)).toEqual(['c-6b', 'g-latin']);
  });

  it('ne prend pas une classe dont le nom est seulement un préfixe du mot', () => {
    expect(matchClasses(['CM1AB'], classes)).toEqual([]);
  });

  it('ne retient chaque classe qu’une fois, dans l’ordre des classes', () => {
    expect(matchClasses(['CM1 - Enseignants', 'CM1 - Élèves'], classes)).toEqual(['c-cm1']);
  });
});

describe('diaryHomeworkBodies', () => {
  const notice = {
    structureId: 's1',
    subject: { id: 'math', name: 'Mathématiques' },
    typeId: 3,
    audienceIds: ['c-cm1a', 'c-6b'],
    published: true,
  };

  it('fait un devoir par classe, à rendre le jour de l’échéance (date locale)', () => {
    const bodies = diaryHomeworkBodies(notice, new Date(2026, 11, 10, 23, 59), '<p>x</p>');
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({
      subject_id: 'math',
      structure_id: 's1',
      audience_id: 'c-cm1a',
      type_id: 3,
      due_date: '2026-12-10',
      is_published: true,
      session_id: null,
    });
    expect(bodies[0]).not.toHaveProperty('exceptional_label');
  });

  it('passe un intitulé libre par `exceptional_label`', () => {
    const [body] = diaryHomeworkBodies(
      { ...notice, subject: { id: 'exceptional', name: 'Sortie', exceptional: true } },
      new Date(2026, 0, 2),
      '',
    );
    expect(body).toMatchObject({ subject_id: 'exceptional', exceptional_label: 'Sortie' });
  });
});

describe('noticeDescription', () => {
  it('met le titre en lien vers l’espace élève, échappé', () => {
    const html = noticeDescription(
      { title: 'Fractions <1>' },
      { intro: 'Exercice en ligne :', period: 'Du 01/12 au 08/12' },
      'https://ent.example',
    );
    expect(html).toBe(
      '<p>Exercice en ligne : <a href="https://ent.example/exercizer#/dashboard/student">Fractions &lt;1&gt;</a></p><p>Du 01/12 au 08/12</p>',
    );
  });
});

describe('schoolbookBody', () => {
  it('transmet groupes, élèves choisis et exclusions tels que la distribution', () => {
    const body = schoolbookBody(
      {
        groupList: [{ _id: 'g1', name: 'CM1 A' }],
        userList: [{ _id: 'u1', name: 'Léa' }],
        exclude: [{ _id: 'u2', name: 'Tom' }],
      },
      { subject: 'Exercice', body: '<p>b</p>' },
      's1',
    );
    expect(body).toEqual({
      subject: 'Exercice',
      body: '<p>b</p>',
      validationType: 'READ',
      isPriority: false,
      structureId: 's1',
      groupIds: ['g1'],
      studentIds: ['u1'],
      excludeIds: ['u2'],
    });
  });
});

describe('reportHasProblem', () => {
  it('signale un échec partiel ou un élève sans parent', () => {
    expect(reportHasProblem({ diary: { created: 2, failed: 0 } })).toBe(false);
    expect(reportHasProblem({ diary: { created: 1, failed: 1 } })).toBe(true);
    expect(
      reportHasProblem({ schoolbook: { sent: 3, withoutRelatives: ['Inès'], failed: false } }),
    ).toBe(true);
  });
});
