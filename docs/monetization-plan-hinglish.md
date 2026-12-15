# SnapFind Paisa Kamane Ka Plan (Monetization) — Hinglish

> Owner ka faisla pehle, implementation baad me. Ye plan approve hone ke baad
> hi app me paywall lagega. Database columns aur payment wale 2 functions
> pehle hi deploy ho chuke hain (neeche "Abhi tak kya hua" dekho) — app me
> abhi koi paywall nahi laga hai, app waise hi chalegi jaisi thi.

## 1. Paisa kaise aayega — poora flow

```
User app kholega
  → Pehle login/signup page aayega (email wala ya local wala)
  → Login ke baad 3 din FREE TRIAL shuru (poora app free)
  → 3 din khatam → PAYWALL screen aayegi (app band, sirf plan lene ka page)
  → User plan select karega (₹299/month, ₹2,499/year, ya ₹899/month Pro)
  → UPI/Card se payment hoga (Razorpay se — India ka sabse asaan tareeka)
  → Payment confirm hote hi Supabase me uska plan ACTIVE ho jayega
  → App khul jayegi, plan ki expiry tak chalegi
  → Expiry ke baad phir paywall — renew karna padega
```

**Tumhe paisa kahan milega:** Razorpay tumhare bank account me paisa bhejega
(2% commission katega Razorpay, baaki tumhara). Supabase free tier par chalega
to pehle mahine tumhara kharcha ₹0 hai.

## 2. Plans aur kimat (tumhari marzi se badal sakti hai)

| Plan | Kimat | Kya milega |
|---|---|---|
| **3 din Trial** | ₹0 | Poora app free, sab features |
| **Plus Monthly** | ₹299/month | Sab features, 30 din |
| **Plus Yearly** | ₹2,499/year | Sab features, 365 din (2 mahine free ke barabar bachat) |
| **Pro Monthly** | ₹899/month | Plus + aane wale Pro features (sync, priority) |

Saawal tumse: **trial khatam hone ke baad app poori band ho jaye (hard
paywall), ya ek halka Free version chale (jaise sirf 1000 photos)?**
Upar wala plan hard paywall wala hai — tumne bola tha “itna kya free me dunga”,
isliye default yahi rakha hai. Badalna ho to bata dena.

## 3. Login ke tareeke aur trial kaise judega

| Login ka tareeka | Trial kahan se ginna shuru hoga | Trial khatam to kya hoga |
|---|---|---|
| Email signup (Supabase) | Signup wale din se 3 din (database me `trial_ends_at` pehle se set hota hai) | Paywall aayega, plan lena padega |
| Local account (username, offline) | Pehli baar account banane se 3 din (phone me date save hogi) | Paywall aayega — plan lene ke liye email account banana padega |
| Bina account (local-only) | Pehli baar app chalane se 3 din | Paywall aayega — upar wale 2 me se koi ek chunna padega |

Matlab: **chahe jsise bhi app kholo, 3 din baad paisa dena padega.** Koi free shortcut nahi.

## 4. Payment kaise lagegi (Razorpay kyun)

- **Razorpay** liya hai kyunki India me UPI (PhonePe/GPay/Paytm) sabse zyada chalta hai, aur setup sabse asaan hai. Stripe bhi chalta hai par India me UPI ke liye Razorpay behtar hai.
- User app me plan dabayega → payment window khulega (UPI/Card/NetBanking) → paisa katega → app khud confirm karke plan chalu kar dega.
- Card/UPI ki details mere paas ya tumhare paas nahi aayengi — seedha Razorpay handle karta hai, isliye safe hai.

## 5. Abhi tak kya hua hai (transparent list)

✅ **Ho gaya:**
- Database me plan wale columns ban gaye (`tier`, `subscription_status`, `current_period_end`)
- 2 payment functions deploy ho gaye: `create-payment-order` (payment order banana), `verify-payment` (payment confirm karke plan active karna)
- 3 din trial wala trigger pehle se tha (signup par `trial_ends_at` set hota hai)

❌ **Abhi nahi hua (plan approve hone ke baad hoga):**
- App me paywall screen (trial khatam par app band karna)
- App me plan select karke payment karne wala button/flow
- Settings → Account me “mera plan” dikhana
- **Razorpay ki asal keys** — ye tumhe deni padengi (neeche dekho)

## 6. Tumhe kya dena padega (sirf ek cheez)

Razorpay par free account banao → live mode ki **Key ID** aur **Key Secret** lo.
Ye keys main Supabase functions me secret ki tarah daal dunga (app code me
kabhi nahi jayengi). Bina keys ke payment button “not configured” dikhayega —
app band nahi hoga, bas payment nahi chalegi. Test mode ki keys pehle mil jati
hain, unse bina asal paise ke test ho jayega.

## 7. Implementation steps (plan approve hone ke baad, isi order me)

1. App me paywall screen: trial khatam par app ki jagah plans dikhenge.
2. Har plan par “Subscribe” button → Razorpay payment window.
3. Payment success → plan active → app khul jayegi. Fail/cancel → paywall par hi rahegi.
4. Settings → Account me tumhara plan aur expiry date dikhegi.
5. Local account walon ke liye bhi 3 din ka trial ginna shuru.
6. Nayi APK + Windows exe banana, phone par test: trial khatam simulate karke paywall check, test payment se plan active check.

## 8. Tumse 3 jawab chahiye (bas ye bata do, baaki mera kaam)

1. **Kimat theek hai?** ₹299/month, ₹2,499/year, ₹899/month Pro — ya badalna hai?
2. **Trial ke baad poora band (hard paywall)** chalegi, ya halka Free version (1000 photos) bhi chalana hai?
3. **Razorpay theek hai payment ke liye?** (UPI wala — meri salah hai haan)

---

### Ek line me

3 din free trial → phir paisa. Paisa Razorpay se aayega, plan Supabase me
active hoga, app tabhi khulegi. Tum bas upar ke 3 jawab de do, main poora
system laga dunga.
