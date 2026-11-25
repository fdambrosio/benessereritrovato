export default function SiteFooter() {
  return (
    <footer className="bg-brand-lavender/50 py-8">
      <div className="max-w-[645px] mx-auto px-4 text-center">
        <p className="text-xs text-brand-gray-medium leading-relaxed">
          Il Test delle 6A e l&apos;eventuale colloquio conoscitivo hanno finalità esclusivamente educativa,
          informativa e di accompagnamento sulle abitudini quotidiane e sullo stile di vita. Non sostituiscono
          in alcun modo il parere, la diagnosi o la terapia di medici, psicologi o altri professionisti sanitari.
        </p>
        <p className="mt-3 text-xs text-brand-gray-medium">
          Roberta Loprieno – Consulente del Benessere (Metodo delle 6A)
          {' '}&middot;{' '}
          <a href="https://www.ilbenessereritrovato.it" className="text-brand-purple hover:underline">
            www.ilbenessereritrovato.it
          </a>
          {' '}&middot;{' '}
          <a href="/privacy-policy" className="text-brand-purple hover:underline">
            Privacy Policy
          </a>
        </p>
      </div>
    </footer>
  );
}
