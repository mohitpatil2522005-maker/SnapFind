import { cn } from '@/lib/utils'

interface SettingRowProps {
  label: string
  description?: string
  children: React.ReactNode
  className?: string
  rowClassName?: string
  action?: React.ReactNode
}

export function SettingRow({
  label,
  description,
  children,
  className = '',
  rowClassName = '',
  action
}: SettingRowProps) {
  const baseRowStyles = 'flex items-start gap-2 py-2'

  return (
    <div className={cn(baseRowStyles, rowClassName, className)}>
      <div className="flex-1">
        {label && (
          <p className="text-sm font-medium text-foreground">{label}</p>
        )}
        {description && (
          <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
        )}
      </div>
      <div>
        {children}
        {action && <div className="mt-0.5">{action}</div>}
      </div>
    </div>
  )
}
