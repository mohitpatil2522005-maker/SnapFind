export interface PlanStats {
  imagesUsed: number
  imagesLimit: number
  localIndexSize: string
  languagesInstalled: number
  activeSubscription: boolean
}

export interface PlanInfo {
  id: string
  name: string
  price: string
  period: string
  features: string[]
  highlighted: boolean
}

export interface FileMetadata {
  id: string
  name: string
  size: string
  date: string
  url: string
}
