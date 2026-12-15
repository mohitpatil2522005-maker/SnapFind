# SnapFind me Supabase add karna — poori detail (Hinglish steps)

Status pehle samajh lo: **app ka code Supabase ke liye pehle se ready hai.**
Login/signup, gallery upload, RLS policies, storage buckets — sab code repo me hai.
Sirf ek cheez missing hai: **tumhara Supabase project URL + anon key**, jo kisi
curl/env me kahin maujood nahi hai. Isiliye APK me login page "not configured"
dikha raha tha. Neeche wale steps karne ke baad ek hi rebuild me cloud login,
cloud signup aur gallery sharing chalne lagegi. Tab tak app offline **local
account** (username + password, isi device par) se khulta hai — ye pehle se
implement kar diya hai, bina account ke app nahi khulega.

## Pehle samjho: app me already kya-kya ready hai

| Feature | Status | Kaise kaam karta hai |
|---|---|---|
| Cloud login / signup (email + password) | ✅ Ready | App pehle login page dikhata hai; Supabase Auth se session banta hai |
| Email confirmation flow | ✅ Ready | Signup ke baad "check your email" screen, resend + "I confirmed" button |
| Local account (offline) | ✅ Ready | Username/password, hash isi phone me store hota hai. Cloud na ho to bhi login kaam karta hai |
| Gallery sharing (photo upload) | ✅ Ready | Rust backend Supabase Storage me upload karta hai (user token + anon key) |
| Public gallery page / selections | ✅ Ready (Edge Functions deploy karne par) | `supabase/functions/` me code ready hai |
| Database tables + RLS + buckets | ✅ Ready (SQL chalana padega) | `supabase/migrations/0001` se `0004` tak saari SQL ready hai |

**Zaroori baat:** gallery sharing ke liye **Supabase se login** karna padega.
Local account sirf app unlock karta hai (offline) — upload ke liye user ka
Supabase token lagta hai aur RLS policy sirf owner ko upload deti hai.

---

## Step 1: Supabase par naya project banao

1. Browser me `https://supabase.com` kholo → **Start your project** → GitHub/Google se free account banao.
2. **New project** banao:
   - Name: `SnapFind` (jo man kare)
   - Database password: **strong password banao aur save kar lo** (note/linked password manager me). Ye baad me kabhi kaam aayega — bhulne par reset ho sakta hai par SQL editor ke liye zaroori nahi.
   - Region: sabse paas wala (jaise `South Asia (Mumbai)` agar option me hai, warna Singapore).
3. Project banne me 1–2 minute lagega. Free tier me project 1 hafte inactive rahe to pause ho jata hai — "Restore project" dabane se wapas chalu ho jata hai.

## Step 2: Database tables + security (SQL) chalao

Supabase Dashboard me left side **SQL Editor** kholo → **New query** →
repo ki `supabase/migrations/` folder se **ek-ek karke poori file paste karo aur Run dabao**.
Order bilkul yehi rahega, upar-neeche mat karna:

1. `0001_init.sql` — tables: profiles, galleries, photos, selections, abuse_events + naye user par profile banane wala trigger.
2. `0002_rls.sql` — Row Level Security: gallery sirf owner ko dikhega/manage hoga, public sirf active gallery dekh sakta hai.
3. `0003_storage.sql` — storage buckets `gallery-photos` aur `gallery-thumbs` (public read, upload sirf owner).
4. `0004_triggers.sql` — `updated_at` time auto-update trigger.

Har file ke liye alag query chalana. Agar koi error aaye to wahi ruk jao aur error mujhe bhejo — aage mat badho.

Check karne ke liye: **Table Editor** me `galleries`, `photos` type ki tables dikhni chahiye.

## Step 3: Project URL + anon key nikalo

1. Dashboard me left-bottom **Settings → API** par jao.
2. Wahan do cheezein milegi:
   - **Project URL** — kuch aisa: `https://abcdefghijklmnopqrst.supabase.co`
   - **Project anon/public key** — lambi si key (`eyJ...` se shuru hoti hai)
3. **service_role key mat lena aur kabhi share mat karna** — wo full database access deti hai. App ko sirf upar wali **anon key** chahiye. Anon key public hoti hai (RLS usko safe rakhta hai), isliye isko app me bake karna theek hai.

## Step 4: Auth settings (test ke liye ek setting change karo)

Dashboard → **Authentication → Providers → Email**:

- **Email provider ON** rakho.
- **Confirm email OFF karo (test ke liye).** Agar ON rakha to signup ke baad email confirm karna padega, aur confirmation link tumhe browser me khelega — phone app me wapas session auto-nahi aayega (kyunki deep-link abhi app me nahi laga). OFF rakhne se signup turant login ho jayega phone par. Baad me production me ON karna hai to deep-link setup alag se hoga — mujhe bol dena.
- **Authentication → URL Configuration** me **Site URL** me apna kuch bhi daal do (jaise `https://example.com`) — abhi ke liye chal jayega kyunki email confirmation OFF hai.

## Step 5: API keys app me daalo (`.env.supabase.local`)

File banao is exact path par (ye git-ignore hai, kabhi repo me commit nahi hogi):

```
C:\Users\mohit\Desktop\PROJECTS\SnapFind\SnapFind\.env.supabase.local
```

Andar sirf do line likho (values tumhare Step 3 wali):

```
SNAPFIND_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co
SNAPFIND_SUPABASE_ANON_KEY=eyJ-apni-poori-anon-key-yahan
```

> `.env.example` file repo me pehle se maujood hai — usi format me bharna hai.
> **URL/key mujhe is chat me bhi paste kar sakte ho** (anon key secret nahi hoti),
> main bake karke APK bana dunga. Ya khud Step 6 wali command chala lena.

## Step 6: APK rebuild karo (ek command)

Terminal (PowerShell) me:

```powershell
cd C:\Users\mohit\Desktop\PROJECTS\SnapFind\SnapFind
npm run build:apk
```

Ye script (`scripts/build-apk.mjs`) khud:
- `.env.supabase.local` padhkar URL/key build me bake kar deta hai,
- release signing keystore lagata hai (`%LOCALAPPDATA%\Android\snapfind\`),
- Android sidecar stub lagata hai,
- signed release APK banata hai → **`Release\SnapFind-v0.1.0-arm64.apk`** (overwrite ho jayega).

Console me dikhega: `build-apk: Supabase config loaded from .env.supabase.local`
— agar iske bajaye `no Supabase credentials found` dikhe to `.env` file galat jagah/format me hai (Step 5 dobara check karo).

**Desktop exe me bhi Supabase chahiye to** build se pehle PowerShell me env set karo:

```powershell
$env:SNAPFIND_SUPABASE_URL="https://abcdefghijklmnopqrst.supabase.co"
$env:SNAPFIND_SUPABASE_ANON_KEY="eyJ-..."
cd C:\Users\mohit\Desktop\PROJECTS\SnapFind\SnapFind
npm run build:release
```

## Step 7: Phone par test karo (checklist)

1. Purani app par hi new APK install karo (`adb install -r ...Release\SnapFind-v0.1.0-arm64.apk` ya file transfer karke). Same signature hai isliye photos/library safe rahegi.
2. App kholo → **pehle login page** aana chahiye (agar pehle se local account login hai to seedha library khulegi — normal hai).
3. **Sign out** karke dekho (Settings → Account) → login page wapas aana chahiye.
4. **Create account** tab → apna email + 8+ char password → **Create account** dabao → seedha app khulna chahiye (Confirm email OFF hai isliye).
5. Sign out → wahi email/password se **Sign in** → app khulna chahiye.
6. Galat password try karo → error message dikhna chahiye, app crash nahi hona chahiye.
7. **Gallery sharing test:** koi photo select karo → Share → gallery banao/upload karo → link/QR milega → dusre browser/phone se link kholo, gallery dikhni chahiye.

Sab ✅ ho gaya matlab Supabase poori tarah jud gaya.

## Step 8: (Optional) Public gallery page — Edge Functions deploy

Gallery ka public viewer page (`/gallery?...`) Edge Functions se chalta hai.
Ye sirf **public link viewer** ke liye hai; login/upload iske bina bhi chalta hai.

- Sabse asan: Supabase Dashboard → **Edge Functions** → teeno functions
  (`track-visit`, `gallery`, `select-photo`) ke liye nayi function banao,
  repo ke `supabase/functions/<name>/index.ts` ka code paste karke Deploy karo.
- Ya CLI se: Supabase CLI install karke project link karo, phir
  `supabase functions deploy` chalao.

## Troubleshooting (common errors)

| Error dikhe | Matlab | Fix |
|---|---|---|
| Login page par "Cloud sign-in is not configured" | Build me URL/key bake nahi hue | Step 5 ki file right jagah hai? Phir Step 6 se rebuild karke nayi APK install karo |
| "Incorrect email or password" signup ke baad bhi | Account bana hi nahi (Confirm email ON tha) | Step 4 me Confirm email OFF karke naya signup try karo |
| Sign in par network error | Internet nahi, ya free project pause hai | Net check karo; Dashboard me project "Paused" hai to Restore karo |
| Gallery upload par 403 / permission error | SQL migrations nahi chale, ya local account se upload try kiya | Step 2 ki chaaro files chalao; gallery ke liye pehle Supabase se login karo |
| Dusre phone par purani app update nahi hoti | Signature mismatch | Hamesha `npm run build:apk` use karo — wahi purana keystore (`%LOCALAPPDATA%\Android\snapfind\`) lagta hai, update smooth hoga |
| `build-apk:` me "no Supabase credentials found" | `.env.supabase.local` nahi mili | File `SnapFind\` folder me honi chahiye, naam bilkul `.env.supabase.local`, aur git-ignore hai isliye darr mat — commit nahi hogi |

## Security yaadein

- **Anon key** public hai (RLS protect karta hai) — app me bake karna theek hai.
- **service_role key** kabhi app, repo, ya chat me mat daalna — wo poora database khol deti hai.
- `.env.supabase.local` git-ignore hai; phir bhi `git status` me dikhe to commit mat karna.
- Release keystore + password: `%LOCALAPPDATA%\Android\snapfind\` — isey samhal kar rakho, bina iske nayi APK purani app ko update nahi kar payegi.

---

### Ek line me summary

Supabase Dashboard me project banao → 4 SQL files chalao → URL + anon key lo →
`.env.supabase.local` me daalo → `npm run build:apk` → phone par install karke
signup/login/gallery test karo. Bas — Supabase app me jud gaya.
