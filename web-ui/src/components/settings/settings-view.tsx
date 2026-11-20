'use client'

import { useState, type ReactNode } from 'react'
import { useTheme } from 'next-themes'
import {
  Bell,
  Check,
  Database,
  FolderSync,
  Languages,
  Lock,
  ScanText,
  ShieldCheck,
  Sparkles,
  UserRound
} from 'lucide-react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

const tabs = [
  { value: 'general', label: 'General', icon: UserRound },
  { value: 'ocr', label: 'OCR', icon: ScanText },
  { value: 'indexing', label: 'Indexing', icon: FolderSync },
  { value: 'privacy', label: 'Privacy', icon: ShieldCheck },
  { value: 'account', label: 'Account', icon: Sparkles }
]

export function SettingsView() {
  const { theme, setTheme } = useTheme()
  const [autoProcess, setAutoProcess] = useState(true)
  const [handwriting, setHandwriting] = useState(false)
  const [confidence, setConfidence] = useState([0.7])
  const [telemetry, setTelemetry] = useState(false)
  const [crashReports, setCrashReports] = useState(true)
  const [localOnly, setLocalOnly] = useState(true)
  const [startup, setStartup] = useState(false)

  return (
    <div className='mx-auto w-full max-w-5xl space-y-6'>
      <div className='space-y-1'>
        <h1 className='text-2xl font-semibold tracking-tight'>Settings</h1>
        <p className='text-muted-foreground text-sm'>
          Configure how SnapFind indexes, reads, and protects your images.
        </p>
      </div>

      <Tabs defaultValue='general' orientation='vertical' className='flex flex-col gap-6 md:flex-row'>
        <TabsList className='flex h-auto w-full flex-row gap-1 overflow-x-auto md:w-48 md:flex-col md:overflow-visible'>
          {tabs.map((tab) => {
            const Icon = tab.icon
            return (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                className='justify-start gap-2 whitespace-nowrap'
              >
                <Icon className='size-4' />
                {tab.label}
              </TabsTrigger>
            )
          })}
        </TabsList>

        <div className='min-w-0 flex-1'>
          <TabsContent value='general' className='mt-0'>
            <Card className='p-6'>
              <SectionTitle
                title='Appearance & language'
                description='Choose how SnapFind looks and which language it uses.'
              />
              <SettingRow label='Theme' description='Follow your system or pick a mode.'>
                <Select value={theme ?? 'system'} onValueChange={setTheme}>
                  <SelectTrigger className='w-36'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='light'>Light</SelectItem>
                    <SelectItem value='dark'>Dark</SelectItem>
                    <SelectItem value='system'>System</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
              <Separator />
              <SettingRow label='Interface language' description='Language for menus and labels.'>
                <Select defaultValue='en'>
                  <SelectTrigger className='w-36'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='en'>English</SelectItem>
                    <SelectItem value='hi'>हिन्दी</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
              <Separator />
              <SettingRow label='Launch at startup' description='Open SnapFind when you sign in.'>
                <Switch checked={startup} onCheckedChange={setStartup} aria-label='Launch at startup' />
              </SettingRow>
            </Card>
          </TabsContent>

          <TabsContent value='ocr' className='mt-0'>
            <Card className='p-6'>
              <SectionTitle
                title='On-device OCR'
                description='Text is read locally. Nothing leaves your device unless you opt in.'
              />
              <SettingRow
                label='Process on import'
                description='Automatically run OCR when new images are added.'
              >
                <Switch
                  checked={autoProcess}
                  onCheckedChange={setAutoProcess}
                  aria-label='Process on import'
                />
              </SettingRow>
              <Separator />
              <SettingRow
                label='Recognition languages'
                description='English and Hindi are installed on this device.'
              >
                <div className='flex items-center gap-1.5'>
                  <Badge variant='secondary'>English</Badge>
                  <Badge variant='secondary'>हिन्दी</Badge>
                </div>
              </SettingRow>
              <Separator />
              <SettingRow
                label='Handwriting recognition'
                description='Available on Plus and Pro plans.'
              >
                <Switch
                  checked={handwriting}
                  onCheckedChange={(checked) => {
                    setHandwriting(checked)
                    if (checked) toast.info('Handwriting OCR requires the Plus plan')
                  }}
                  aria-label='Handwriting recognition'
                />
              </SettingRow>
              <Separator />
              <div className='space-y-3'>
                <div className='flex items-center justify-between'>
                  <Label className='text-sm font-medium'>Confidence threshold</Label>
                  <span className='text-muted-foreground font-mono text-xs'>
                    {Math.round(confidence[0] * 100)}%
                  </span>
                </div>
                <Slider
                  value={confidence}
                  max={1}
                  step={0.05}
                  onValueChange={setConfidence}
                  aria-label='Confidence threshold'
                />
                <p className='text-muted-foreground text-xs'>
                  Results below this confidence are hidden from search by default.
                </p>
              </div>
            </Card>
          </TabsContent>

          <TabsContent value='indexing' className='mt-0'>
            <Card className='p-6'>
              <SectionTitle
                title='Indexed folders'
                description='SnapFind watches these folders and indexes new images automatically.'
              />
              <div className='space-y-2'>
                {['~/Pictures/Screenshots', '~/Downloads', '~/Pictures/Camera'].map((folder) => (
                  <div
                    key={folder}
                    className='flex items-center gap-3 rounded-md border px-3 py-2.5'
                  >
                    <FolderSync className='text-muted-foreground size-4' />
                    <span className='font-mono text-xs'>{folder}</span>
                    <Badge variant='outline' className='ml-auto text-[10px]'>
                      Watching
                    </Badge>
                  </div>
                ))}
              </div>
              <div className='mt-4 flex gap-2'>
                <Input placeholder='Add a folder path' className='max-w-sm' />
                <Button variant='outline' onClick={() => toast.success('Folder added (demo)')}>
                  Add
                </Button>
              </div>
              <Separator className='my-6' />
              <SettingRow
                label='Exclude patterns'
                description='Comma-separated glob patterns that are skipped while scanning.'
              >
                <Input defaultValue='*.thumb, node_modules/**' className='w-64' />
              </SettingRow>
            </Card>
          </TabsContent>

          <TabsContent value='privacy' className='mt-0'>
            <Card className='p-6'>
              <SectionTitle
                title='Privacy & data'
                description='Local-first by default. You decide what, if anything, is shared.'
              />
              <SettingRow
                label='Local-only mode'
                description='Disable all network features including sync and cloud OCR.'
              >
                <Switch
                  checked={localOnly}
                  onCheckedChange={setLocalOnly}
                  aria-label='Local-only mode'
                />
              </SettingRow>
              <Separator />
              <SettingRow
                label='Anonymous telemetry'
                description='Share crash-free usage statistics. Never image text or paths.'
              >
                <Switch
                  checked={telemetry}
                  onCheckedChange={setTelemetry}
                  aria-label='Anonymous telemetry'
                />
              </SettingRow>
              <Separator />
              <SettingRow
                label='Crash reports'
                description='Send scrubbed diagnostics when the app unexpectedly quits.'
              >
                <Switch
                  checked={crashReports}
                  onCheckedChange={setCrashReports}
                  aria-label='Crash reports'
                />
              </SettingRow>
              <Separator />
              <div className='bg-muted/50 flex items-start gap-3 rounded-lg border p-4'>
                <Lock className='text-primary mt-0.5 size-4' />
                <div className='space-y-1'>
                  <p className='text-sm font-medium'>Encrypted local database</p>
                  <p className='text-muted-foreground text-xs'>
                    Your index is encrypted with SQLCipher (AES-256). The key stays in your OS keychain.
                  </p>
                </div>
                <Badge variant='secondary' className='ml-auto'>
                  <Check className='size-3' /> On
                </Badge>
              </div>
            </Card>
          </TabsContent>

          <TabsContent value='account' className='mt-0'>
            <Card className='p-6'>
              <SectionTitle title='Your plan' description='Manage your subscription and cloud credits.' />
              <div className='flex flex-wrap items-center gap-4 rounded-lg border p-4'>
                <div className='bg-primary/10 text-primary flex size-10 items-center justify-center rounded-lg'>
                  <Sparkles className='size-5' />
                </div>
                <div className='min-w-0 flex-1'>
                  <div className='flex items-center gap-2'>
                    <p className='font-semibold'>Free plan</p>
                    <Badge variant='secondary' className='text-[10px]'>
                      Current
                    </Badge>
                  </div>
                  <p className='text-muted-foreground text-xs'>
                    1,000 images · local OCR · offline search
                  </p>
                </div>
                <div className='w-full space-y-1.5 sm:w-40'>
                  <div className='text-muted-foreground flex justify-between text-[11px]'>
                    <span>Images used</span>
                    <span>248 / 1,000</span>
                  </div>
                  <div className='bg-muted h-1.5 overflow-hidden rounded-full'>
                    <div className='bg-primary h-full w-[24.8%] rounded-full' />
                  </div>
                </div>
              </div>
              <div className='mt-4 grid gap-3 sm:grid-cols-2'>
                <PlanCard
                  name='Plus'
                  price='₹299 / month'
                  features={['10,000 images', 'Encrypted sync', 'Handwriting OCR', '5 cloud credits']}
                />
                <PlanCard
                  name='Pro'
                  price='₹899 / month'
                  features={['Unlimited images', 'Multi-device sync', 'Priority OCR', '100 cloud credits']}
                  highlighted
                />
              </div>
              <div className='mt-6 flex flex-wrap items-center gap-4 text-xs text-muted-foreground'>
                <span className='flex items-center gap-1.5'>
                  <Database className='size-3.5' /> Local index: 18.4 MB
                </span>
                <span className='flex items-center gap-1.5'>
                  <Languages className='size-3.5' /> 2 languages installed
                </span>
                <span className='flex items-center gap-1.5'>
                  <Bell className='size-3.5' /> No active subscription
                </span>
              </div>
            </Card>
          </TabsContent>
        </div>
      </Tabs>
    </div>
  )
}

function SectionTitle({ title, description }: { title: string; description: string }) {
  return (
    <div className='mb-5 space-y-1'>
      <h2 className='text-base font-semibold'>{title}</h2>
      <p className='text-muted-foreground text-sm'>{description}</p>
    </div>
  )
}

function SettingRow({
  label,
  description,
  children,
  className
}: {
  label: string
  description: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-center justify-between gap-6 py-4', className)}>
      <div className='space-y-0.5'>
        <Label className='text-sm font-medium'>{label}</Label>
        <p className='text-muted-foreground text-xs'>{description}</p>
      </div>
      <div className='shrink-0'>{children}</div>
    </div>
  )
}

function PlanCard({
  name,
  price,
  features,
  highlighted = false
}: {
  name: string
  price: string
  features: string[]
  highlighted?: boolean
}) {
  return (
    <div
      className={cn(
        'rounded-lg border p-4',
        highlighted ? 'bg-primary/5 border-primary/40' : 'bg-card'
      )}
    >
      <div className='flex items-center justify-between'>
        <p className='font-semibold'>{name}</p>
        {highlighted && <Badge className='text-[10px]'>Popular</Badge>}
      </div>
      <p className='mt-1 text-lg font-semibold'>{price}</p>
      <ul className='text-muted-foreground mt-3 space-y-1.5 text-xs'>
        {features.map((feature) => (
          <li key={feature} className='flex items-center gap-2'>
            <Check className='size-3 text-emerald-500' />
            {feature}
          </li>
        ))}
      </ul>
      <Button
        variant={highlighted ? 'default' : 'outline'}
        size='sm'
        className='mt-4 w-full'
        onClick={() => toast.success(`Upgrade to ${name} (demo)`)}
      >
        Choose {name}
      </Button>
    </div>
  )
}
