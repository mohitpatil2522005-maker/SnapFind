'use client'

import { SectionTitle } from './section-title'
import { SettingRow } from './setting-row'
import { ScaledImage } from './scaled-image'
import { PlanStats } from './types'

interface SubscriptionSettingsProps {
  stats?: Partial<PlanStats>
}

export function SubscriptionSettings({ stats }: SubscriptionSettingsProps) {
  const statsData: PlanStats = {
    imagesUsed: stats?.imagesUsed ?? 1250,
    imagesLimit: stats?.imagesLimit ?? 500,
    localIndexSize: stats?.localIndexSize ?? '45 MB',
    languagesInstalled: stats?.languagesInstalled ?? 8,
    activeSubscription: stats?.activeSubscription ?? false
  }

  const recentImages = [
    {
      id: '1',
      name: 'receipt-123.jpg',
      size: '124 KB',
      date: '2 hours ago',
      url: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAHgAyADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+oL//Z'
    },
    {
      id: '2',
      name: 'notes-456.jpg',
      size: '89 KB',
      date: '5 hours ago',
      url: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAHgAyADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9k='
    },
    {
      id: '3',
      name: 'screenshot-789.jpg',
      size: '156 KB',
      date: '1 day ago',
      url: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAHgAyADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9k='
    }
  ]

  return (
    <div className="space-y-6 mb-8">
      <SectionTitle
        title="Subscription Status"
        description="Manage your subscription and payment details"
      />

      {/* Active Subscription */}
      {statsData.activeSubscription ? (
        <div className="bg-gradient-to-r from-primary/10 to-secondary/10 rounded-lg border p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-lg">Active Subscription</h3>
              <p className="text-muted-foreground text-sm">Plus Plan</p>
            </div>
            <Badge variant="default">Active</Badge>
          </div>

          <div className="space-y-3">
            {statsData.activeSubscription && (
              <>
                <SettingRow
                  label="Next Billing Date"
                  description="Date when your subscription will auto-renew"
                >
                  <span className="text-sm font-medium">Nov 30, 2026</span>
                </SettingRow>
                <SettingRow
                  label="Payment Method"
                  description="Credit card ending in •••• 4242"
                >
                  <span className="text-sm font-medium">Visa</span>
                </SettingRow>
                <SettingRow
                  label="Cycle"
                  description="Monthly billing cycle"
                >
                  <span className="text-sm font-medium">Monthly</span>
                </SettingRow>
                <SettingRow
                  label="Billing Info"
                >
                  <Button variant="outline" size="sm">
                    Update Payment Info
                  </Button>
                </SettingRow>
              </>
            )}
          </div>

          <div className="pt-4 border-t space-y-2">
            <SettingRow label="Usage Overview">
              <div className="space-y-1 text-sm">
                <div className="flex justify-between items-center gap-4">
                  <span className="text-muted-foreground">Image Credits</span>
                  <span>{statsData.imagesUsed} / {statsData.imagesLimit}</span>
                </div>
                <div className="flex justify-between items-center gap-4">
                  <span className="text-muted-foreground">Languages</span>
                  <span>{statsData.languagesInstalled} languages</span>
                </div>
                <div className="flex justify-between items-center gap-4">
                  <span className="text-muted-foreground">Storage</span>
                  <span>{statsData.localIndexSize}</span>
                </div>
              </div>
            </SettingRow>
          </div>
        </div>
      ) : (
        <div className="bg-muted/50 rounded-lg border p-6 text-center">
          <p className="text-muted-foreground mb-4">You're not currently subscribed</p>
          <Button>
            View Available Plans
          </Button>
        </div>
      )}

      {/* Recent Images */}
      {!statsData.activeSubscription && (
        <div>
          <SectionTitle
            title="Recent Images"
            description="Your last scanned images are still available"
          />
          <div className="flex gap-3 overflow-x-auto pb-4">
            {recentImages.map((image) => (
              <ScaledImage
                key={image.id}
                imageUrl={image.url}
                name={image.name}
                size={64}
                thumbnail={false}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
