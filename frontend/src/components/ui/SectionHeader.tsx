export function SectionHeader({ title, subtitle }: { title: string, subtitle?: string }) {
  return (
    <div className="text-center mb-16 max-w-3xl mx-auto">
      <h2 className="text-3xl font-bold text-brand-dark tracking-tight sm:text-4xl mb-4">
        {title}
      </h2>
      {subtitle && <p className="text-lg text-text-secondary">{subtitle}</p>}
    </div>
  );
}
