import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

// Compile in memory using the existing TypeScript dependency, without adding a test runner.
function loadTypeScript(relativePath, imports = {}) {
  const filename = path.resolve(import.meta.dirname, '..', relativePath);
  const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename,
  }).outputText;
  const compiledModule = { exports: {} };
  const requireFromFile = createRequire(filename);
  runInNewContext(code, {
    module: compiledModule,
    exports: compiledModule.exports,
    require: (specifier) => imports[specifier] ?? requireFromFile(specifier),
  }, { filename });
  return compiledModule.exports;
}

const data = loadTypeScript('src/data/six-a.ts');
const engine = loadTypeScript('src/lib/scoring/engine.ts', { '@/data/six-a': data });
const personalData = loadTypeScript('src/lib/personal-data.ts');
const questions = data.sixAAreas.flatMap((area) => area.questions);
const answersFor = (problem, resource) => Object.fromEntries(
  questions.map((question) => [question.id, question.id % 2 ? problem : resource]),
);

test('the PDF has six areas, 12 sequential ABCD questions and two global items', () => {
  assert.equal(data.sixAAreas.length, 6);
  assert.equal(questions.length, 12);
  assert.equal(questions.map((question) => question.id).join(','), '1,2,3,4,5,6,7,8,9,10,11,12');
  for (const area of data.sixAAreas) assert.equal(area.questions.length, 2);
  for (const question of questions) {
    assert.equal(question.scoring, question.id % 2 ? 'inverse' : 'descending');
  }
  assert.equal(data.sixASelfAssessmentItems.map((item) => item.id).join(','), 'stress,felicita');
  assert.equal(data.sixAOptions.map((option) => option.label).join('|'),
    'Quasi sempre / Molto spesso|Spesso|Raramente|Quasi mai / Mai');
});

test('all 16 answer pairs follow the PDF scoring for every area', () => {
  const values = ['A', 'B', 'C', 'D'];
  for (const [problemIndex, problem] of values.entries()) {
    for (const [resourceIndex, resource] of values.entries()) {
      const scores = engine.calculateSixAScores(answersFor(problem, resource));
      const expected = problemIndex + 1 + (4 - resourceIndex);
      assert.equal(scores.length, 6);
      for (const score of scores) {
        assert.equal(score.raw, expected);
        assert.equal(score.normalized, Math.round(((expected - 2) / 6) * 1000) / 10);
      }
    }
  }
});

test('each area is scored independently and includes both extreme scores', () => {
  const answers = answersFor('A', 'D');
  answers[1] = 'D';
  answers[2] = 'A';
  const scores = engine.calculateSixAScores(answers);
  assert.equal(scores[0].raw, 8);
  assert.equal(scores[0].normalized, 100);
  for (const score of scores.slice(1)) {
    assert.equal(score.raw, 2);
    assert.equal(score.normalized, 0);
  }
});

test('missing, unknown and invalid answers are rejected before scoring', () => {
  const complete = answersFor('B', 'C');
  assert.equal(data.sixAAnswersSchema.safeParse(complete).success, true);
  const missing = { ...complete };
  delete missing[12];
  for (const invalid of [missing, { ...complete, 13: 'A' }, { ...complete, 1: 'E' }, {}]) {
    assert.equal(data.sixAAnswersSchema.safeParse(invalid).success, false);
    assert.throws(() => engine.calculateSixAScores(invalid));
  }
});

test('global sliders require integers 1–10; only stress is reversed in the mean', () => {
  for (const invalid of [
    { stress: 0, felicita: 5 }, { stress: 5, felicita: 11 },
    { stress: 1.5, felicita: 5 }, { stress: 5 }, { stress: 5, felicita: 5, extra: 1 },
  ]) {
    assert.equal(data.sixASelfAssessmentSchema.safeParse(invalid).success, false);
  }
  for (const [stress, felicita, expected] of [[1, 10, 10], [10, 1, 1], [4, 8, 7.5]]) {
    const answers = data.sixASelfAssessmentSchema.parse({ stress, felicita });
    assert.equal(engine.calculateSelfAssessmentAverage(answers, data.sixASelfAssessmentItems), expected);
  }
});

test('profile displays all lowest-scoring areas and keeps stored labels readable', () => {
  const { default: SixAProfile } = loadTypeScript('src/components/wizard/SixAProfile.tsx', {
    'next/dynamic': { default: () => () => null },
    '@/data/six-a': data,
  });
  const areas = engine.calculateSixAScores(answersFor('B', 'C'));
  areas[2].label = 'Atteggiamento Mentale (Emozioni e Stress)';
  areas[3].label = 'Attività Mentale (Focus e Igiene Digitale)';
  areas[2].raw = 2;
  areas[3].raw = 2;
  const render = () => renderToStaticMarkup(createElement(SixAProfile, {
    areas,
    selfAssessmentAverage: 7.5,
    selfAssessmentAnswers: { stress: 4, felicita: 8 },
  })).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');

  const tied = render();
  assert.match(tied, /Le aree su cui vale la pena portare più attenzione sono: Atteggiamento Mentale, Attività Mentale\./);
  assert.match(tied, /Indicatore sintetico di percezione attuale: 7\.5 \/ 10/);
  assert.doesNotMatch(tied, /Emozioni e Stress|Focus e Igiene Digitale|non emerge una priorità relativa/);

  for (const area of areas) area.raw = 2;
  const allEqual = render();
  assert.match(allEqual, /Le sei aree hanno lo stesso punteggio: non emerge una priorità relativa\./);
  assert.match(allEqual, /Alimentazione, Attività Fisica, Atteggiamento Mentale, Attività Mentale, Ambiente, Affettività e Relazioni/);
});

test('legacy scoring is unchanged', () => {
  assert.equal(engine.scoreAnswer('A', 'descending'), 4);
  assert.equal(engine.scoreAnswer('A', 'inverse'), 1);
  assert.equal(engine.calculateRawScore({ 1: 'A', 25: 'D' }, [
    { id: 1, scoring: 'descending' }, { id: 25, scoring: 'inverse' },
  ]), 8);
  assert.equal(engine.normalizeScore(8, 2, { min: 25, max: 100 }), 100);
});

function loadActions(prisma, sendSixAAdminNotification, sendAdminNotification = async () => {}) {
  return loadTypeScript('src/app/(consultation)/actions.ts', {
    '@/lib/db': { prisma },
    '@/lib/email/send': { sendSixAAdminNotification, sendAdminNotification },
    '@/lib/personal-data': personalData,
    '@/lib/scoring/engine': engine,
    '@/data/six-a': data,
    '@/data/tests/locus-of-control': loadTypeScript('src/data/tests/locus-of-control.ts'),
    '@/data/tests/eventi-salute': loadTypeScript('src/data/tests/eventi-salute.ts'),
    '@/data/tests/medicine-alternative': loadTypeScript('src/data/tests/medicine-alternative.ts'),
    '@/data/tests/leadership': loadTypeScript('src/data/tests/leadership.ts'),
    '@/data/self-assessment': loadTypeScript('src/data/self-assessment.ts'),
    '@/data/lite-questions': loadTypeScript('src/data/lite-questions.ts'),
  });
}

test('server action persists the new answers without inventing legacy scores', async () => {
  const writes = [];
  const notifications = [];
  const actions = loadActions({
    submission: {
      create: async ({ data }) => { writes.push(data); return { id: 'test-only-id', ...data }; },
      update: async (query) => { writes.push(query); },
    },
  }, async (id) => { notifications.push(id); });
  const answers = answersFor('D', 'A');
  const result = await actions.submitSixAConsultation({
    personalData: { nome: '  Test  ', email: '  test@example.com  ', telefono: ' +39 333 123 4567 ' },
    sixAAnswers: answers,
    selfAssessmentAnswers: { stress: 1, felicita: 10 },
  });
  assert.equal(writes.length, 2);
  assert.equal(writes[0].nome, 'Test');
  assert.equal(writes[0].email, 'test@example.com');
  assert.equal(writes[0].telefono, '+39 333 123 4567');
  assert.deepEqual(JSON.parse(writes[0].sixAAnswers), answers);
  assert.deepEqual(JSON.parse(writes[0].selfAssessmentAnswers), { stress: 1, felicita: 10 });
  for (const field of ['locusScore', 'locusNormalized', 'eventiSaluteScore', 'medicineAlternativeScore', 'leadershipScore']) {
    assert.equal(writes[0][field], undefined);
  }
  assert.equal(result.version, '6a');
  assert.equal(result.submissionId, 'test-only-id');
  assert.equal(result.scores.areas.length, 6);
  assert.equal(result.scores.selfAssessmentAverage, 10);
  assert.equal(result.emailSent, true);
  assert.deepEqual(notifications, ['test-only-id']);
  assert.equal(writes[1].data.emailSent, true);
});

test('server action rejects incomplete requests without persistence or email', async () => {
  const unexpected = async () => { assert.fail('Invalid data must not reach persistence or email'); };
  const actions = loadActions({ submission: { create: unexpected, update: unexpected } }, unexpected);
  const valid = {
    personalData: { nome: 'Test', email: 'test@example.com' },
    sixAAnswers: answersFor('B', 'C'),
    selfAssessmentAnswers: { stress: 5, felicita: 5 },
  };
  for (const invalid of [
    { ...valid, sixAAnswers: {} },
    { ...valid, personalData: { nome: ' ' } },
    { ...valid, personalData: { nome: 'Test' } },
    { ...valid, personalData: { nome: 'Test', email: 'non-valida', telefono: '3331234567' } },
    { ...valid, personalData: { nome: 'Test', email: 'test@example.com', telefono: '123' } },
    { ...valid, selfAssessmentAnswers: { stress: 0, felicita: 5 } },
    { ...valid, unknown: true },
  ]) {
    await assert.rejects(() => actions.submitSixAConsultation(invalid), /Dati non validi/);
  }
});

test('personal data requires at least one valid contact and trims supplied values', () => {
  const schema = personalData.personalDataSchema;
  for (const contact of [
    { email: 'test@example.com' },
    { telefono: '333 123 4567' },
    { email: ' test@example.com ', telefono: ' +39 (333) 123-4567 ' },
  ]) {
    assert.equal(schema.safeParse({ nome: 'Test', ...contact }).success, true);
  }
  const parsed = schema.parse({ nome: ' Test ', email: ' test@example.com ', telefono: '  ' });
  assert.equal(parsed.nome, 'Test');
  assert.equal(parsed.email, 'test@example.com');
  assert.equal(parsed.telefono, undefined);
  for (const contact of [
    {}, { email: ' ', telefono: ' ' },
    { email: 'test@example' },
    { telefono: '123456' },
    { telefono: '1234567890123456' },
    { telefono: '333abc1234567' },
    { telefono: '++393331234567' },
    { email: 'test@example.com', telefono: '123' },
    { email: 'invalid', telefono: '3331234567' },
    { email: `${'a'.repeat(250)}@example.com` },
  ]) {
    assert.equal(schema.safeParse({ nome: 'Test', ...contact }).success, false);
  }
});

test('legacy submission validates and saves contacts without adding them to the email', async () => {
  const writes = [];
  const notifications = [];
  const actions = loadActions({
    submission: {
      create: async ({ data }) => { writes.push(data); return { id: 'legacy-test', ...data }; },
      update: async () => {},
    },
  }, async () => {}, async (data) => { notifications.push(data); });
  const input = {
    personalData: { nome: ' Test ', email: ' test@example.com ', telefono: ' 333 123 4567 ' },
    locusAnswers: { 1: 'A' },
    eventiSaluteAnswers: { 1: 'A' },
    medicineAlternativeAnswers: { 1: 'A' },
    leadershipAnswers: { 1: 'A' },
    selfAssessmentAnswers: { stress: 5, felicita: 5 },
  };
  await assert.rejects(() => actions.submitConsultation({
    ...input, personalData: { nome: 'Test' },
  }), /Dati non validi/);
  assert.equal(writes.length, 0);
  await actions.submitConsultation(input);
  assert.equal(writes[0].nome, 'Test');
  assert.equal(writes[0].email, 'test@example.com');
  assert.equal(writes[0].telefono, '333 123 4567');
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].submission.email, null);
  assert.equal(notifications[0].submission.telefono, null);
});

function fakeReact() {
  return {
    ...React,
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
  };
}

test('personal data page returns to the previous questionnaire after saving a valid contact', () => {
  const wizardTypes = loadTypeScript('src/types/wizard.ts');
  for (const [returnPath, expected] of [
    ['questionario', '/questionario'],
    ['stile-di-vita', '/stile-di-vita'],
  ]) {
    const destinations = [];
    const saved = [];
    const { default: Page } = loadTypeScript('src/app/(consultation)/dati-personali/page.tsx', {
      react: fakeReact(),
      'next/navigation': {
        useRouter: () => ({ push: (path) => destinations.push(path) }),
        useSearchParams: () => new URLSearchParams({ ritorno: returnPath }),
      },
      '@/components/wizard/WizardShell': { default: ({ children }) => createElement('div', null, children) },
      '@/context/WizardContext': {
        useWizard: () => ({
          state: { personalData: { nome: 'Test', telefono: '333 123 4567' } },
          setPersonalData: (value) => saved.push(value),
          setCurrentStep: () => {},
        }),
      },
      '@/types/wizard': wizardTypes,
      '@/lib/personal-data': personalData,
    });
    const page = Page();
    const shell = page.props.children.type();
    let prevented = false;
    shell.props.children.props.onSubmit({ preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(shell.props.nextFormId, 'dati-personali');
    assert.equal(saved[0].telefono, '333 123 4567');
    assert.deepEqual(destinations, [expected]);
    const markup = renderToStaticMarkup(page);
    assert.match(markup, /type="tel"[^>]*autoComplete="tel"/);
    assert.match(markup, /type="email"[^>]*autoComplete="email"/);
    assert.match(markup, /<form id="dati-personali" class="space-y-5" noValidate=""/);
    assert.match(markup, /primo contatto gratuito dopo l&#x27;invio del questionario/);
  }
});

test('personal data form prevents navigation and reports missing or invalid contacts', () => {
  for (const [contact, field] of [
    [{}, 'contatto'],
    [{ email: 'non-valida', telefono: '3331234567' }, 'email'],
  ]) {
    const errors = [];
    const destinations = [];
    const { default: Page } = loadTypeScript('src/app/(consultation)/dati-personali/page.tsx', {
      react: {
        ...fakeReact(),
        useState: (initial) => [
          typeof initial === 'function' ? initial() : initial,
          (value) => errors.push(value),
        ],
      },
      'next/navigation': {
        useRouter: () => ({ push: (path) => destinations.push(path) }),
        useSearchParams: () => new URLSearchParams(),
      },
      '@/components/wizard/WizardShell': { default: () => null },
      '@/context/WizardContext': {
        useWizard: () => ({
          state: { personalData: { nome: 'Test', ...contact } },
          setPersonalData: () => assert.fail('Invalid contact must not be saved'),
          setCurrentStep: () => {},
        }),
      },
      '@/types/wizard': loadTypeScript('src/types/wizard.ts'),
      '@/lib/personal-data': personalData,
    });
    const shell = Page().props.children.type();
    shell.props.children.props.onSubmit({ preventDefault: () => {} });
    assert.ok(errors[0][field]);
    assert.equal(destinations.length, 0);
  }
});

test('wizard navigation associates the next button with the personal data form', () => {
  const { default: WizardShell } = loadTypeScript('src/components/wizard/WizardShell.tsx', {
    '@/components/ui/ProgressBar': { default: () => null },
    '@/components/ui/Card': { default: ({ children }) => createElement('div', null, children) },
    '@/components/ui/Button': { default: ({ children, type, form }) => createElement('button', { type, form }, children) },
    '@/types/wizard': loadTypeScript('src/types/wizard.ts'),
  });
  const markup = renderToStaticMarkup(createElement(WizardShell, {
    title: 'Test', currentStep: 1, nextFormId: 'dati-personali',
  }, createElement('form', { id: 'dati-personali' })));
  assert.match(markup, /<button type="submit" form="dati-personali">Avanti<\/button>/);
});

test('a completed 6A questionnaire with old personal data returns for a contact', async () => {
  const destinations = [];
  const answers = answersFor('B', 'C');
  const state = {
    personalData: { nome: 'Test' },
    sixAAnswers: answers,
    selfAssessmentAnswers: { stress: 5, felicita: 5 },
  };
  const { default: Page } = loadTypeScript('src/app/(consultation)/questionario/page.tsx', {
    react: fakeReact(),
    'next/navigation': { useRouter: () => ({ push: (path) => destinations.push(path) }) },
    '@/components/wizard/WizardShell': { default: () => null },
    '@/components/ui/RadioGroup': { default: () => null },
    '@/components/ui/SliderScale': { default: () => null },
    '@/context/WizardContext': {
      useWizard: () => ({
        state,
        setSixAAnswers: () => assert.fail('Existing answers must be retained'),
        setSelfAssessmentAnswers: () => assert.fail('Existing answers must be retained'),
        setCurrentStep: () => {},
      }),
    },
    '@/types/wizard': loadTypeScript('src/types/wizard.ts'),
    '@/data/six-a': data,
    '@/lib/personal-data': personalData,
    '../actions': { submitSixAConsultation: () => assert.fail('Must not submit without a contact') },
  });
  await Page().props.onNext();
  assert.deepEqual(destinations, ['/dati-personali?ritorno=questionario']);
  assert.equal(state.sixAAnswers, answers);
});

test('legacy questionnaire saves current lifestyle data before requesting a missing contact', async () => {
  const destinations = [];
  const saved = [];
  const lifestyleData = {
    foodHabits: {}, lifestyleIndicators: {}, dailyDiet: {}, noteAggiuntive: 'Test',
  };
  const { default: Page } = loadTypeScript('src/app/(consultation)/stile-di-vita/page.tsx', {
    react: fakeReact(),
    'next/navigation': { useRouter: () => ({ push: (path) => destinations.push(path) }) },
    '@/components/wizard/WizardShell': { default: () => null },
    '@/components/ui/CheckboxItem': { default: () => null },
    '@/context/WizardContext': {
      useWizard: () => ({
        state: { personalData: { nome: 'Test' }, lifestyleData },
        setLifestyleData: (value) => saved.push(value),
        setCurrentStep: () => {},
      }),
    },
    '@/types/wizard': loadTypeScript('src/types/wizard.ts'),
    '@/data/lifestyle': { foodHabitItems: [], lifestyleIndicators: [] },
    '@/lib/personal-data': personalData,
    '../actions': { submitConsultation: () => assert.fail('Must not submit without a contact') },
  });
  await Page().props.onNext();
  assert.equal(saved[0], lifestyleData);
  assert.deepEqual(destinations, ['/dati-personali?ritorno=stile-di-vita']);
});
