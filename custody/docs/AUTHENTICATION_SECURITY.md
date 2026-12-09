# الدخول والجلسات والأمان (AUTHENTICATION_SECURITY)

## 1. الحسابات

- **مفيش مدير افتراضي** ولا كلمة مرور افتراضية. التثبيت الجديد بيقول «لازم أول مدير»، وأول مدير بيتعمل من الخادم بس:
  ```bash
  php tools/create-admin.php --username admin --name "مدير النظام"              # بيسأل عن كلمة المرور من غير ما تظهر
  php tools/create-admin.php --username admin --name "مدير النظام" --password-stdin < pw.txt
  # على Docker:
  docker compose -f deploy/docker-compose.yml exec app php tools/create-admin.php --username admin --name "مدير النظام"
  ```
  المدير الجديد بيتطلب منه يغيّر كلمة المرور أول دخول (إلا مع `--no-force-change`). الأداة بتشتغل من سطر الأوامر بس (الويب 404).
- لو قاعدة قديمة فيها حساب بكلمة المرور القديمة `admin123`، السيستم بيجبره يغيّرها.
- **كلمة مرور مؤقتة**: أي كلمة مرور بيحطها مدير لمستخدم (جديد أو إعادة تعيين) مؤقتة: المستخدم مايقدرش يعمل أي حاجة غير تغييرها (الفحص على السيرفر).

## 2. كلمات المرور

| البند | القيمة |
|---|---|
| التخزين | `password_hash` بـ **Argon2id** (bcrypt لو PHP مافيهوش Argon2) — salt عشوائي لكل كلمة، وإعادة hash تلقائي لو الإعدادات اتغيّرت |
| الطول | `password_min_length` = 10، ولازم حروف وأرقام |
| الممنوع | الكلمات الشائعة وتنويعاتها (password، admin، qwerty، handinhand، hih، 123456789a…)، وكلمة فيها اسم المستخدم، ونفس الكلمة القديمة |
| تغيير كلمة المرور | بيطلب القديمة، وبيلغي **كل** الجلسات التانية (`sess_ver`) |

## 3. الحماية من التخمين

| الطبقة | الحد |
|---|---|
| لكل حساب | `login_max_failures` = 5 محاولات غلط ← قفل `login_lock_minutes` = 15 دقيقة (رد 423) |
| لكل IP | `login_ip_max_failures` = 100 (كبير علشان موظفين المكتب بيطلعوا بنفس الـ IP) |
| Nginx | `HIH_LOGIN_RATE` = 10 طلب/دقيقة لكل IP على `auth.login` و`auth.mfa` (رد 429) |
| وقت الرد | الاسم غير الموجود بيتفحص بـ hash وهمي بنفس الخوارزمية — مفيش فرق في الوقت يكشف الأسماء الموجودة |
| الرسالة | نفس الرسالة للاسم الغلط وكلمة المرور الغلط |
| عنوان العميل | `REMOTE_ADDR` بس. `trust_proxy` مقفول، وNginx بيمسح `X-Real-IP` الجاي من العميل |

كل محاولة فاشلة بتتسجل في سجل العمليات («محاولة دخول فاشلة») وفي `login_attempts`.

## 4. التحقق بخطوتين (TOTP)

- أي مستخدم يفعّله من «حسابي» بتطبيق زي Google Authenticator / Microsoft Authenticator (QR أو المفتاح).
- السر متخزن **مشفّر** بـ libsodium (`secretbox`) بمفتاح مشتق من `app_key` — من غير `app_key` مايتفكش. **لازم `app_key` يتحفظ في نسخة آمنة**؛ لو ضاع، كل المستخدمين محتاجين يعيدوا تفعيل التحقق.
- الكود صالح لخطوة 30 ثانية (± خطوة)، و**مايتقبلش نفس الكود مرتين** (`totp_last`).
- الدخول: كلمة المرور الأول ← بعدين الكود (`auth.mfa`)، والجلسة ماتتفتحش قبل الاتنين.
- الإلغاء محتاج كلمة المرور + كود. والمدير (`user_save`) يقدر يعمل **إعادة تعيين** للتحقق لمستخدم ضيّع موبايله (`users.mfa_reset`) ومتسجل.
- **إلزامي** لأصحاب صلاحيات معينة عبر `mfa_required_perms` في الإعدادات (فاضي حاليًا). المقترح: `['user_save','title_save','user_impersonate','req_admin']`.

## 5. الجلسات

| البند | القيمة |
|---|---|
| الكوكي | `custody_sid` — `HttpOnly`، `Secure` (على HTTPS)، `SameSite=Lax`، `session.use_strict_mode=1` |
| الملفات | `session_path` (على Docker volume `sessions`، بعيد عن تنظيف PHP العام) |
| الخمول | `session_minutes` = 360 دقيقة، مع تنبيه قبلها بـ `session_warn_minutes` = 5 وزرار «استمرار الجلسة» |
| الحد الأقصى | `session_absolute_hours` = 12 ساعة من الدخول مهما كان شغّال |
| تغيير المعرّف | بعد الدخول، وكل `session_regen_minutes` = 30 دقيقة |
| الإلغاء | تغيير كلمة المرور أو إعادة تعيينها أو إيقاف الحساب بيقفل كل الجلسات القديمة (`sess_ver`). وتغيير الصلاحيات بيتطبق من الطلب الجاي على طول (الحساب وصلاحياته بيتقروا من القاعدة في كل طلب) |
| الدخول باسم مستخدم | بصلاحية `user_impersonate`، لحساب صلاحياته جزء من صلاحيات اللي بيدخل، والرجوع بزرار، ومتسجل؛ وبيتقفل لو صلاحية الأصلي اتشالت |

## 6. الطلبات

- **CSRF**: توكن عشوائي في الجلسة، لازم في هيدر `X-CSRF-Token` لكل POST (وإلا 419).
- GET للقراءة بس و POST للتعديل بس (غير كده 405).
- كل POST في معاملة واحدة.

## 7. رؤوس الأمان

| الهيدر | القيمة |
|---|---|
| Content-Security-Policy | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'` |
| Strict-Transport-Security | `max-age=31536000` (على HTTPS) |
| X-Frame-Options | `SAMEORIGIN` (و`DENY` لصفحة التوقيع) |
| X-Content-Type-Options | `nosniff` |
| Referrer-Policy | `same-origin` (و`no-referrer` لصفحة التوقيع) |
| Permissions-Policy | `camera=(), microphone=(), geolocation=()` |

`style-src 'unsafe-inline'` موجود علشان ألوان الأنواع والرسوم بتتحط كـ style؛ السكربتات inline ممنوعة تمامًا.

## 8. الأسرار

| السر | مكانه | مش موجود في |
|---|---|---|
| كلمة مرور قاعدة البيانات | `deploy/secrets/db_password` ← `/run/secrets/db_password` (`HIH_DB_PASS_FILE`) | git، الصورة، `.env`، السجلات |
| كلمة مرور root لـ MySQL | `deploy/secrets/db_root_password` (الحاوية db بس) | التطبيق |
| `app_key` | `deploy/secrets/app_key` ← `HIH_APP_KEY_FILE` | git، الصورة |
| مفتاح فك النسخ الاحتياطية (age) | **برّه السيرفر** (خزنة/مدير كلمات مرور + نسخة ورقية/USB في خزنة) | السيرفر |
| شهادة TLS الخاصة | `deploy/certs/privkey.pem` | git، الصورة |

من غير Docker: نفس المتغيرات (`HIH_DB_PASS_FILE`, `HIH_APP_KEY_FILE`...) أو `config.local.php` برّه git (`.htaccess` بيمنعه).
