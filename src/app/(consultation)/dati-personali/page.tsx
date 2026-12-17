'use client';

import { Suspense, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import WizardShell from '@/components/wizard/WizardShell';
import { useWizard } from '@/context/WizardContext';
import { FULL_WIZARD_STEPS, WIZARD_STEPS } from '@/types/wizard';
import { personalDataSchema } from '@/lib/personal-data';
import type { PersonalData } from '@/types/wizard';

type FormErrors = Partial<Record<keyof PersonalData | 'contatto', string>>;

function DatiPersonaliForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, setPersonalData, setCurrentStep } = useWizard();

  const [form, setForm] = useState<PersonalData>(() => ({
    nome: state.personalData?.nome ?? '',
    telefono: state.personalData?.telefono ?? '',
    email: state.personalData?.email ?? '',
  }));
  const [errors, setErrors] = useState<FormErrors>({});

  useEffect(() => {
    setCurrentStep(1);
  }, [setCurrentStep]);

  const updateField = (field: keyof PersonalData, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      if (field === 'telefono' || field === 'email') delete next.contatto;
      return next;
    });
  };

  const handleNext = () => {
    const parsed = personalDataSchema.safeParse(form);
    if (!parsed.success) {
      const newErrors: FormErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'nome' || field === 'telefono' || field === 'email' || field === 'contatto') {
          newErrors[field] ??= issue.message;
        }
      }
      setErrors(newErrors);
      return;
    }
    setErrors({});
    setPersonalData(parsed.data);
    router.push(searchParams.get('ritorno') === 'stile-di-vita' ? FULL_WIZARD_STEPS[7].path : WIZARD_STEPS[2].path);
  };

  const handleBack = () => {
    router.push(WIZARD_STEPS[0].path);
  };

  const inputClass = (field: keyof PersonalData) =>
    `w-full px-3 py-3 text-base border rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-purple/50 ${
      errors[field] ? 'border-red-400 bg-red-50' : 'border-brand-gray-light focus:border-brand-purple'
    }`;

  return (
    <WizardShell
      title="Dati Personali"
      subtitle="Inserisci il tuo nome e almeno un recapito per continuare."
      currentStep={1}
      onBack={handleBack}
      nextFormId="dati-personali"
    >
      <form id="dati-personali" className="space-y-5" noValidate onSubmit={(event) => {
        event.preventDefault();
        handleNext();
      }}>
        {searchParams.has('ritorno') && (
          <p role="status" className="text-sm text-brand-charcoal">
            Per inviare il questionario, controlla il nome e inserisci almeno un recapito valido. Le tue risposte sono state conservate.
          </p>
        )}
        <div>
          <label htmlFor="nome" className="block text-sm font-medium text-brand-charcoal mb-1">
            Nome <span className="text-red-500" aria-hidden="true">*</span>
          </label>
          <input
            id="nome"
            type="text"
            autoComplete="given-name"
            required
            maxLength={100}
            value={form.nome}
            onChange={(e) => updateField('nome', e.target.value)}
            className={inputClass('nome')}
            placeholder="Il tuo nome"
            aria-invalid={!!errors.nome}
            aria-describedby={errors.nome ? 'nome-error' : undefined}
          />
          {errors.nome && <p id="nome-error" role="alert" className="text-sm text-red-600 mt-1">{errors.nome}</p>}
          </div>
        <div>
          <p id="contatti-info" className="text-sm text-brand-charcoal">
            Inserisci il telefono, l&apos;email o entrambi. Li useremo solo per un primo contatto gratuito dopo l&apos;invio del questionario.
          </p>
          {errors.contatto && <p id="contatto-error" role="alert" className="text-sm text-red-600 mt-2">{errors.contatto}</p>}
        </div>
        <div>
          <label htmlFor="telefono" className="block text-sm font-medium text-brand-charcoal mb-1">
            Telefono
          </label>
          <input
            id="telefono"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={30}
            value={form.telefono ?? ''}
            onChange={(e) => updateField('telefono', e.target.value)}
            className={inputClass('telefono')}
            placeholder="Il tuo numero di telefono"
            aria-invalid={!!(errors.telefono || errors.contatto)}
            aria-describedby={`contatti-info${errors.contatto ? ' contatto-error' : ''}${errors.telefono ? ' telefono-error' : ''}`}
          />
          {errors.telefono && <p id="telefono-error" role="alert" className="text-sm text-red-600 mt-1">{errors.telefono}</p>}
        </div>
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-brand-charcoal mb-1">
            Email
          </label>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            value={form.email ?? ''}
            onChange={(e) => updateField('email', e.target.value)}
            className={inputClass('email')}
            placeholder="La tua email"
            aria-invalid={!!(errors.email || errors.contatto)}
            aria-describedby={`contatti-info${errors.contatto ? ' contatto-error' : ''}${errors.email ? ' email-error' : ''}`}
          />
          {errors.email && <p id="email-error" role="alert" className="text-sm text-red-600 mt-1">{errors.email}</p>}
        </div>
      </form>
    </WizardShell>
  );
}

export default function DatiPersonaliPage() {
  return <Suspense fallback={null}><DatiPersonaliForm /></Suspense>;
}
