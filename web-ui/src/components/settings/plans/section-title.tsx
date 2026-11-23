import { cn } from '@/lib/utils'

export type SectionVariant = 'default' | 'bordered' | 'subtle'

interface SectionTitleProps {
  title: string
  description?: string
  variant?: SectionVariant
  align?: 'left' | 'center'
  className?: string
}

export function SectionTitle({
  title,
  description,
  variant = 'default',
  align = 'left',
  className = ''
}: SectionTitleProps) {
  const baseStyles = 'mb-2'
  const alignStyles = align === 'center' ? 'text-center' : ''
  const variantStyles = {
    default: 'mb-6',
    bordered: 'mb-12 pb-4 border-b space-y-2',
    subtle: 'mb-4'
  }[variant]

  return (
    <div className={cn(baseStyles, alignStyles, variantStyles, className)}>
      {title && (
        <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      )}
      {description && (
        <p className="text-muted-foreground text-sm leading-relaxed">
          {description}
        </p>
      )}
    </div>
  )
}
