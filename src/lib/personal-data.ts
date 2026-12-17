import { z } from 'zod/v4';

const optionalContact = z.string().trim().optional().transform((value) => value || undefined);

const emailSchema = optionalContact.pipe(
  z.email('Inserisci un indirizzo email valido').max(254, 'Email troppo lunga').optional(),
);

const phoneSchema = optionalContact.pipe(
  z.string()
    .max(30, 'Numero di telefono troppo lungo')
    .refine((value) => {
      const digits = value.replace(/\D/g, '');
      return /^\+?[\d ()\-./]+$/.test(value) && digits.length >= 7 && digits.length <= 15;
    }, 'Inserisci un numero di telefono valido')
    .optional(),
);

export const personalDataSchema = z.object({
  nome: z.string().trim().min(1, 'Il nome è obbligatorio').max(100, 'Nome troppo lungo'),
  telefono: phoneSchema,
  email: emailSchema,
}).superRefine((data, ctx) => {
  if (!data.telefono && !data.email) {
    ctx.addIssue({
      code: 'custom',
      path: ['contatto'],
      message: 'Inserisci almeno un numero di telefono o un indirizzo email',
    });
  }
});
