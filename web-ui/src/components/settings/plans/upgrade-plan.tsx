'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { SectionTitle } from './section-title'
import { SettingRow } from './setting-row'
import { PlanCard } from './plan-card'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { PlanStats } from './types'

interface UpgradePlanProps {
  stats?: Partial<PlanStats>
}

export function UpgradePlan({ stats }: UpgradePlanProps) {
  const [upgrading, setUpgrading] = useState(false)

  const statsData: PlanStats = {
    imagesUsed: stats?.imagesUsed ?? 1250,
    imagesLimit: stats?.imagesLimit ?? 500,
    localIndexSize: stats?.localIndexSize ?? '45 MB',
    languagesInstalled: stats?.languagesInstalled ?? 8,
    activeSubscription: stats?.activeSubscription ?? false
  }

  const plans = [
    {
      id: 'free',
      name: 'Free',
      price: '$0',
      period: 'month',
      features: [
        '25 monthly image search credits',
        'Local OCR processing',
        '3 language packs installed',
        'Full history access'
      ],
      highlighted: false
    },
    {
      id: 'plus',
      name: 'Plus',
      price: '$9',
      period: 'month',
      features: [
        '500 monthly image search credits',
        'Local OCR processing',
        '8 language packs installed',
        'Advanced search filters',
        'Priority support'
      ],
      highlighted: true
    },
    {
      id: 'pro',
      name: 'Pro',
      price: '$19',
      period: 'month',
      features: [
        '1,500 monthly image search credits',
        'Unlimited OCR processing',
        'All 100+ language packs',
        'Advanced analytics',
        'Custom models',
        '24/7 priority support'
      ],
      highlighted: false
    }
  ]

  const handleUpgrade = async (plan: typeof plans[0]) => {
    setUpgrading(true)

    // Simulate upgrade API call
    await new Promise(resolve => setTimeout(resolve, 1500))

    const upgradeData: PlanUpgradeData = {
      plan: plan.id as 'free' | 'plus' | 'pro',
      success: true,
      appVersion: '1.4.2',
      timestamp: new Date().toISOString()
    }

    console.log('Upgrade initiated:', upgradeData)

    toast.success(`Successfully upgraded to ${plan.name}!`)

    setUpgrading(false)
  }

  return (
    <div className="space-y-6 mb-8">
      <div className="grid gap-0.5 pb-4">
        <div className="relative flex items-center py-2">
          <span className="pr-4 text-xs text-muted-foreground">
            {statsData.imagesUsed} / {statsData.imagesLimit} images used
          </span>
          <div className="flex-1 bg-muted rounded-full h-1.5">
            <div
              className="bg-primary h-1.5 rounded-full"
              style={{ width: `${(statsData.imagesUsed / statsData.imagesLimit) * 100}%` }}
            />
          </div>
        </div>
        <p className="text-muted-foreground text-xs mt-1">
          {statsData.imagesLimit - statsData.imagesUsed} image credits remaining
        </p>
      </div>

      <SectionTitle
        title="Choose your plan"
        description="Select the perfect plan for your needs"
      />

      <div className="grid md:grid-cols-3 gap-4">
        {plans.map((plan) => (
          <PlanCard
            key={plan.id}
            name={plan.name}
            price={plan.price}
            features={plan.features}
            highlighted={plan.highlighted}
            onSelect={() => handleUpgrade(plan)}
          />
        ))}
      </div>

      <div className="text-sm text-muted-foreground pt-4 border-t">
        <p>All plans include:</p>
        <ul className="space-y-1 mt-2 text-xs">
          <li className="flex items-center gap-2">
            <span>✓</span> Local-first processing for privacy
          </li>
          <li className="flex items-center gap-2">
            <span>✓</span> Cross-platform support
          </li>
          <li className="flex items-center gap-2">
            <span>✓</span> Sync across devices
          </li>
        </ul>
      </div>
    </div>
  )
}

interface PlanUpgradeData {
  plan: 'free' | 'plus' | 'pro'
  success: boolean
  appVersion: string
  timestamp: string
}
