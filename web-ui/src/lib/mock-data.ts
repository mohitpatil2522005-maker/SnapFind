import type { ImageRecord } from '@/lib/types'

type Seed = Pick<
  ImageRecord,
  | 'id'
  | 'name'
  | 'folder'
  | 'source'
  | 'createdAt'
  | 'width'
  | 'height'
  | 'fileSize'
  | 'engine'
  | 'confidence'
  | 'wordCount'
  | 'languages'
  | 'fullText'
  | 'tone'
  | 'favorite'
>

const seeds: Seed[] = [
  {
    id: 'img-001',
    name: 'wifi-router-setup.png',
    folder: 'Screenshots',
    source: 'screenshot',
    createdAt: '2026-11-18T09:24:00.000Z',
    width: 1920,
    height: 1080,
    fileSize: 842_312,
    engine: 'Windows OCR',
    confidence: 0.98,
    wordCount: 42,
    languages: ['en'],
    fullText:
      'Router Admin · WiFi Settings. Network name: Studio-5G. WiFi password: hunter2-2026. WPA3-Personal. Guest network: Studio-Guest. Remember to update the router firmware.',
    tone: 0,
    favorite: true
  },
  {
    id: 'img-002',
    name: 'invoice-november.jpg',
    folder: 'Receipts',
    source: 'camera',
    createdAt: '2026-11-17T16:02:00.000Z',
    width: 3024,
    height: 4032,
    fileSize: 2_418_900,
    engine: 'Apple Vision',
    confidence: 0.94,
    wordCount: 68,
    languages: ['en'],
    fullText:
      'INVOICE #INV-2026-1184. Bluebird Coffee Roasters. Date: 17 Nov 2026. Total: ₹1,284.00. GST 18%: ₹196.00. Paid via UPI. Thank you for your business.',
    tone: 1,
    favorite: false
  },
  {
    id: 'img-003',
    name: 'boarding-pass.png',
    folder: 'Travel',
    source: 'screenshot',
    createdAt: '2026-11-16T06:41:00.000Z',
    width: 1179,
    height: 2556,
    fileSize: 612_440,
    engine: 'Apple Vision',
    confidence: 0.96,
    wordCount: 31,
    languages: ['en'],
    fullText:
      'BOARDING PASS. IndiGo 6E 2031. Delhi DEL to Bengaluru BLR. 22 Nov 2026, 07:15. Seat 14A. Gate 22B. Boarding 06:30. Booking ref: Q7X2LM.',
    tone: 2,
    favorite: true
  },
  {
    id: 'img-004',
    name: 'error-stacktrace.png',
    folder: 'Screenshots',
    source: 'screenshot',
    createdAt: '2026-11-15T11:08:00.000Z',
    width: 2560,
    height: 1440,
    fileSize: 1_204_880,
    engine: 'Windows OCR',
    confidence: 0.91,
    wordCount: 87,
    languages: ['en'],
    fullText:
      'TypeError: Cannot read properties of undefined (reading "token"). at AuthService.refresh (auth.service.ts:142:19) at async InterceptorFn (http.interceptor.ts:38:7). Check the refresh token flow.',
    tone: 3,
    favorite: false
  },
  {
    id: 'img-005',
    name: 'medicine-label.jpg',
    folder: 'Health',
    source: 'camera',
    createdAt: '2026-11-12T20:10:00.000Z',
    width: 4032,
    height: 3024,
    fileSize: 3_092_100,
    engine: 'ML Kit',
    confidence: 0.87,
    wordCount: 54,
    languages: ['en'],
    fullText:
      'Azithral 500 mg. Take one tablet daily for 3 days after food. Prescription: Dr. A. Menon. Batch AX2291. Expiry 08/2027. Store below 30°C.',
    tone: 4,
    favorite: false
  },
  {
    id: 'img-006',
    name: 'wifi-guest-note.png',
    folder: 'Screenshots',
    source: 'screenshot',
    createdAt: '2026-11-10T14:33:00.000Z',
    width: 1920,
    height: 1080,
    fileSize: 498_220,
    engine: 'Windows OCR',
    confidence: 0.93,
    wordCount: 24,
    languages: ['en'],
    fullText:
      'Guest WiFi: Studio-Guest. Password: welcome2026. Valid until 30 Nov. Ask Rohan if the captcha appears again.',
    tone: 5,
    favorite: false
  },
  {
    id: 'img-007',
    name: 'grocery-list.jpg',
    folder: 'Personal',
    source: 'camera',
    createdAt: '2026-11-08T08:55:00.000Z',
    width: 3024,
    height: 4032,
    fileSize: 1_886_400,
    engine: 'Tesseract',
    confidence: 0.79,
    wordCount: 19,
    languages: ['en'],
    fullText:
      'Milk 2L, eggs 12, sourdough, coffee beans, avocados, detergent, dish soap. Pick up after 6pm.',
    tone: 6,
    favorite: false
  },
  {
    id: 'img-008',
    name: 'bank-statement.png',
    folder: 'Finance',
    source: 'download',
    createdAt: '2026-11-05T19:12:00.000Z',
    width: 1654,
    height: 2339,
    fileSize: 924_310,
    engine: 'Apple Vision',
    confidence: 0.95,
    wordCount: 112,
    languages: ['en'],
    fullText:
      'HDFC Bank Statement. Account XXXX 4471. Period 01 Oct - 31 Oct 2026. Opening balance ₹42,180. Salary credit ₹1,24,000 on 01 Oct. Closing balance ₹1,53,742.',
    tone: 7,
    favorite: true
  },
  {
    id: 'img-009',
    name: 'conference-badge.jpg',
    folder: 'Travel',
    source: 'camera',
    createdAt: '2026-10-28T10:05:00.000Z',
    width: 4032,
    height: 3024,
    fileSize: 2_760_400,
    engine: 'ML Kit',
    confidence: 0.82,
    wordCount: 27,
    languages: ['en'],
    fullText:
      'React Conf 2026. Attendee: Mohit Sharma. Company: SnapFind. Badge ID RC-4471. Access: All talks + workshop.',
    tone: 0,
    favorite: false
  },
  {
    id: 'img-010',
    name: 'flight-itinerary.pdf',
    folder: 'Travel',
    source: 'import',
    createdAt: '2026-10-22T13:47:00.000Z',
    width: 1240,
    height: 1754,
    fileSize: 1_442_000,
    engine: 'Tesseract',
    confidence: 0.88,
    wordCount: 63,
    languages: ['en'],
    fullText:
      'Itinerary. Bengaluru BLR 07:40 → Delhi DEL 10:05. IndiGo 6E 2044. Terminal 1. Baggage 15 kg. Confirmation: K8P2QW.',
    tone: 1,
    favorite: false
  },
  {
    id: 'img-011',
    name: 'github-2fa.png',
    folder: 'Screenshots',
    source: 'screenshot',
    createdAt: '2026-10-18T17:29:00.000Z',
    width: 1920,
    height: 1080,
    fileSize: 356_700,
    engine: 'Windows OCR',
    confidence: 0.97,
    wordCount: 21,
    languages: ['en'],
    fullText:
      'Two-factor authentication. Recovery codes: 4f2a-91bc, 7d3e-08aa, c91f-22de. Store these somewhere safe.',
    tone: 2,
    favorite: true
  },
  {
    id: 'img-012',
    name: 'restaurant-receipt.jpg',
    folder: 'Receipts',
    source: 'camera',
    createdAt: '2026-10-11T21:14:00.000Z',
    width: 3024,
    height: 4032,
    fileSize: 1_990_000,
    engine: 'Apple Vision',
    confidence: 0.9,
    wordCount: 38,
    languages: ['en'],
    fullText:
      'The Rice Room. Table 12. 2 × Butter Naan ₹160. 1 × Paneer Tikka ₹420. 1 × Dal Makhani ₹280. Total ₹860 incl. taxes.',
    tone: 3,
    favorite: false
  },
  {
    id: 'img-013',
    name: 'lab-report.png',
    folder: 'Health',
    source: 'import',
    createdAt: '2026-10-03T09:31:00.000Z',
    width: 1654,
    height: 2339,
    fileSize: 1_108_000,
    engine: 'Tesseract',
    confidence: 0.76,
    wordCount: 74,
    languages: ['en'],
    fullText:
      'Complete Blood Count. Haemoglobin 14.2 g/dL. WBC 6,800 /µL. Platelets 2.4 lakh. All values within normal range.',
    tone: 4,
    favorite: false
  },
  {
    id: 'img-014',
    name: 'product-screenshot.png',
    folder: 'Screenshots',
    source: 'screenshot',
    createdAt: '2026-09-26T12:18:00.000Z',
    width: 1440,
    height: 900,
    fileSize: 720_600,
    engine: 'Windows OCR',
    confidence: 0.92,
    wordCount: 46,
    languages: ['en'],
    fullText:
      'SnapFind pricing. Free: 1,000 images. Plus: ₹299/month. Pro: ₹899/month. All plans include local OCR and offline search.',
    tone: 5,
    favorite: false
  },
  {
    id: 'img-015',
    name: 'wifi-bill.jpg',
    folder: 'Receipts',
    source: 'camera',
    createdAt: '2026-09-19T18:40:00.000Z',
    width: 3024,
    height: 4032,
    fileSize: 2_240_000,
    engine: 'ML Kit',
    confidence: 0.85,
    wordCount: 33,
    languages: ['en'],
    fullText:
      'Broadband bill September 2026. Account 8871-2290. Amount due ₹999. Due date 05 Oct 2026. UPI ID: snapfind@upi.',
    tone: 6,
    favorite: false
  },
  {
    id: 'img-016',
    name: 'handwritten-notes.jpg',
    folder: 'Personal',
    source: 'camera',
    createdAt: '2026-09-08T07:22:00.000Z',
    width: 4032,
    height: 3024,
    fileSize: 3_410_000,
    engine: 'Apple Vision',
    confidence: 0.68,
    wordCount: 29,
    languages: ['en'],
    fullText:
      'Ideas for SnapFind: global hotkey, clipboard OCR, drag box to copy. Ask Riya about the Hindi dataset. Prototype by Friday.',
    tone: 7,
    favorite: false
  }
]

export const mockImages: ImageRecord[] = seeds.map((seed) => ({
  ...seed,
  mimeType: seed.name.endsWith('.pdf') ? 'application/pdf' : seed.name.endsWith('.png') ? 'image/png' : 'image/jpeg'
}))

export const mockFolders = Array.from(new Set(mockImages.map((image) => image.folder))).sort()
