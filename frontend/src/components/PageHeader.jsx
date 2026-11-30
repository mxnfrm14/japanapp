export default function PageHeader({ title, jp, description, actions, className = 'mb-6' }) {
  return (
    <header className={`flex flex-wrap items-start justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        {jp ? (
          <p lang="ja" className="font-cjk text-3xl font-bold leading-tight text-text-primary md:text-4xl">
            {jp}
          </p>
        ) : null}
        <h1 className={`font-display font-bold text-text-primary ${jp ? 'text-base text-text-secondary md:text-lg' : 'text-2xl md:text-3xl'}`}>
          {title}
        </h1>
        {description ? <p className="mt-1 text-text-secondary">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}
