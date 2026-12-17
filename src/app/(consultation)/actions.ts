'use server';

import { z } from 'zod/v4';
import { prisma } from '@/lib/db';
import { calculateRawScore, normalizeScore, getInterpretation, calculateSelfAssessmentAverage, calculateSixAScores } from '@/lib/scoring/engine';
import { sixAAnswersSchema, sixASelfAssessmentSchema, sixASelfAssessmentItems } from '@/data/six-a';
import { locusOfControlTest } from '@/data/tests/locus-of-control';
import { eventiSaluteTest } from '@/data/tests/eventi-salute';
import { medicineAlternativeTest } from '@/data/tests/medicine-alternative';
import { leadershipTest } from '@/data/tests/leadership';
import { selfAssessmentItems } from '@/data/self-assessment';
import { liteSelfAssessmentItems } from '@/data/lite-questions';
import { sendAdminNotification, sendSixAAdminNotification } from '@/lib/email/send';
import { personalDataSchema } from '@/lib/personal-data';
import type { AnswerValue } from '@/types/test';
import type { PersonalData, LifestyleData } from '@/types/wizard';

const answerValueSchema = z.enum(['A', 'B', 'C', 'D']);

const sixASubmitSchema = z.strictObject({
  personalData: personalDataSchema,
  sixAAnswers: sixAAnswersSchema,
  selfAssessmentAnswers: sixASelfAssessmentSchema,
});

export async function submitSixAConsultation(data: z.input<typeof sixASubmitSchema>) {
  const parsed = sixASubmitSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error('Dati non validi. Rispondi a tutte le 14 domande e controlla i campi.');
  }
  const { personalData, sixAAnswers, selfAssessmentAnswers } = parsed.data;
  const areas = calculateSixAScores(sixAAnswers);
  const selfAssessmentAverage = calculateSelfAssessmentAverage(selfAssessmentAnswers, sixASelfAssessmentItems);
  const submission = await prisma.submission.create({
    data: {
      nome: personalData.nome,
      telefono: personalData.telefono,
      email: personalData.email,
      sixAAnswers: JSON.stringify(sixAAnswers),
      selfAssessmentAnswers: JSON.stringify(selfAssessmentAnswers),
      selfAssessmentAverage,
      locusAnswers: '{}',
      eventiSaluteAnswers: '{}',
      medicineAlternativeAnswers: '{}',
      leadershipAnswers: '{}',
      lifestyleAnswers: '{}',
      isLite: false,
    },
  });

  let emailSent = false;
  try {
    await sendSixAAdminNotification(submission.id);
    await prisma.submission.update({ where: { id: submission.id }, data: { emailSent: true } });
    emailSent = true;
  } catch {
    console.error('Invio della notifica Test delle 6A non riuscito.');
  }

  return {
    version: '6a' as const,
    submissionId: submission.id,
    scores: { areas, selfAssessmentAverage, selfAssessmentAnswers },
    emailSent,
  };
}

const submitDataSchema = z.object({
  personalData: personalDataSchema,
  locusAnswers: z.record(z.string(), answerValueSchema),
  eventiSaluteAnswers: z.record(z.string(), answerValueSchema),
  medicineAlternativeAnswers: z.record(z.string(), answerValueSchema),
  leadershipAnswers: z.record(z.string(), answerValueSchema),
  selfAssessmentAnswers: z.record(z.string(), z.number().min(1).max(10)),
  lifestyleData: z.any().optional(),
  isLite: z.boolean().optional(),
});

interface SubmitData {
  personalData: PersonalData;
  locusAnswers: Record<number, AnswerValue>;
  eventiSaluteAnswers: Record<number, AnswerValue>;
  medicineAlternativeAnswers: Record<number, AnswerValue>;
  leadershipAnswers: Record<number, AnswerValue>;
  selfAssessmentAnswers: Record<string, number>;
  lifestyleData?: LifestyleData;
  isLite?: boolean;
}

export async function submitConsultation(data: SubmitData) {
  // Validate input
  const parsed = submitDataSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error('Dati non validi. Controlla i campi e riprova.');
  }
  const isLite = data.isLite ?? true;

  // Calculate scores for each test
  // Use the actual number of answered questions for normalization
  const locusAnsweredCount = Object.keys(data.locusAnswers).length;
  const locusRaw = calculateRawScore(data.locusAnswers, locusOfControlTest.questions);
  const locusNorm = normalizeScore(locusRaw, locusAnsweredCount, locusOfControlTest.fullScoreRange);
  const locusInterp = getInterpretation(locusNorm, locusOfControlTest.interpretations);

  const eventiAnsweredCount = Object.keys(data.eventiSaluteAnswers).length;
  const eventiRaw = calculateRawScore(data.eventiSaluteAnswers, eventiSaluteTest.questions);
  const eventiNorm = normalizeScore(eventiRaw, eventiAnsweredCount, eventiSaluteTest.fullScoreRange);
  const eventiInterp = getInterpretation(eventiNorm, eventiSaluteTest.interpretations);

  const medicineAnsweredCount = Object.keys(data.medicineAlternativeAnswers).length;
  const medicineRaw = calculateRawScore(data.medicineAlternativeAnswers, medicineAlternativeTest.questions);
  const medicineNorm = normalizeScore(medicineRaw, medicineAnsweredCount, medicineAlternativeTest.fullScoreRange);
  const medicineInterp = getInterpretation(medicineNorm, medicineAlternativeTest.interpretations);

  const leadershipAnsweredCount = Object.keys(data.leadershipAnswers).length;
  const leadershipRaw = calculateRawScore(data.leadershipAnswers, leadershipTest.questions);
  const leadershipNorm = normalizeScore(leadershipRaw, leadershipAnsweredCount, leadershipTest.fullScoreRange);
  const leadershipInterp = getInterpretation(leadershipNorm, leadershipTest.interpretations);

  const saItems = isLite ? liteSelfAssessmentItems : selfAssessmentItems;
  const selfAssessmentAvg = calculateSelfAssessmentAverage(data.selfAssessmentAnswers, saItems);

  // Save to database
  const submission = await prisma.submission.create({
    data: {
      nome: parsed.data.personalData.nome,
      telefono: parsed.data.personalData.telefono,
      email: parsed.data.personalData.email,

      locusAnswers: JSON.stringify(data.locusAnswers),
      eventiSaluteAnswers: JSON.stringify(data.eventiSaluteAnswers),
      medicineAlternativeAnswers: JSON.stringify(data.medicineAlternativeAnswers),
      leadershipAnswers: JSON.stringify(data.leadershipAnswers),
      selfAssessmentAnswers: JSON.stringify(data.selfAssessmentAnswers),
      lifestyleAnswers: JSON.stringify(data.lifestyleData ?? {}),

      isLite: data.isLite ?? true,

      locusScore: locusRaw,
      locusNormalized: locusNorm,
      eventiSaluteScore: eventiRaw,
      eventiSaluteNormalized: eventiNorm,
      medicineAlternativeScore: medicineRaw,
      medicineAlternativeNormalized: medicineNorm,
      leadershipScore: leadershipRaw,
      leadershipNormalized: leadershipNorm,
      selfAssessmentAverage: selfAssessmentAvg,

      locusInterpretation: locusInterp.key,
      eventiInterpretation: eventiInterp.key,
      medicineInterpretation: medicineInterp.key,
      leadershipInterpretation: leadershipInterp.key,
    },
  });

  // Send email (non-blocking - don't fail the submission if email fails)
  let emailSent = false;
  try {
    await sendAdminNotification({
      submission: {
        ...submission,
        telefono: null,
        email: null,
        locusNormalized: locusNorm,
        eventiSaluteNormalized: eventiNorm,
        medicineAlternativeNormalized: medicineNorm,
        leadershipNormalized: leadershipNorm,
      },
      locusInterp,
      eventiInterp,
      medicineInterp,
      leadershipInterp,
      selfAssessmentAvg,
      lifestyleData: data.lifestyleData ?? ({} as LifestyleData),
    });
    emailSent = true;
    await prisma.submission.update({
      where: { id: submission.id },
      data: { emailSent: true },
    });
  } catch (error) {
    console.error('Failed to send email notification:', error);
  }

  return {
    submissionId: submission.id,
    scores: {
      locus: { raw: locusRaw, normalized: locusNorm, interpretation: locusInterp },
      eventiSalute: { raw: eventiRaw, normalized: eventiNorm, interpretation: eventiInterp },
      medicineAlternative: { raw: medicineRaw, normalized: medicineNorm, interpretation: medicineInterp },
      leadership: { raw: leadershipRaw, normalized: leadershipNorm, interpretation: leadershipInterp },
      selfAssessmentAverage: selfAssessmentAvg,
      selfAssessmentAnswers: data.selfAssessmentAnswers,
    },
    emailSent,
  };
}
