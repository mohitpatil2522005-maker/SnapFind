import { cn } from '@/lib/utils'

interface PlanCardProps {
  name: string
  price: string
  features: string[]
  highlighted?: boolean
  onSelect: () => void
  className?: string
}

export function PlanCard({
  name,
  price,
  features,
  highlighted = false,
  onSelect,
  className = ''
}: PlanCardProps) {
  const baseStyles = 'flex flex-col p-6 border-2 rounded-xl transition-all'
  const baseColors = 'cursor-pointer hover:shadow-md'
  const highlightedStyles = `border-primary ${baseColors} ${className}`
  const defaultStyles = `border-border ${baseColors} ${className}`

  return (
    <div
      className={cn(
        baseStyles,
        highlighted ? highlightedStyles : defaultStyles
      )}
      onClick={onSelect}
    >
      {highlighted && (
        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
          <div className="bg-primary text-primary-foreground text-xs font-medium px-3 py-1 rounded-full">
            POPULAR
          </div>
        </div>
      )}

      <div className="mb-4">
        <h3 className="text-lg font-semibold text-foreground mb-1">{name}</h3>
        <div className="flex items-center gap-1">
          <span className="text-2xl font-bold text-foreground">{price}</span>
          <span className="text-sm text-muted-foreground">/{name.toLowerCase()}</span>
        </div>
      </div>

      <ul className="space-y-2 mb-6 flex-1">
        {features.map((feature, index) => (
          <li key={index} className="flex items-start gap-2 text-sm">
            <svg
              className="w-4 h-4 text-primary flex-shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
            <span>{feature}</span>
          </li>
        ))}
      </ul>

      <Button
        className={cn(
          'w-full sign-up-button',
          highlighted && 'bg-primary text-primary-foreground hover:bg-primary/90'
        )}
      >
        {name === 'Plus' ? 'Go to Plus' : name === 'Pro' ? 'Go to Pro' : 'Choose Free'}
      </Button>
    </div>
  )
}
