<?php
// الدخول، كلمات المرور، القفل بعد المحاولات الخاطئة، إنهاء الجلسات، التحقق بخطوتين، CSRF، ترويسات الأمان

$anon = new Client();
T::denied($anon->get('items.list'), 401, 'زائر من غير دخول ماينفعش يشوف الأصول');
T::denied($anon->post('items.save', ['name' => 'x']), 401, 'زائر من غير دخول ماينفعش يحفظ');

$r = $anon->post('auth.login', ['username' => 'nobody_' . t_uid(''), 'password' => 'whatever-123']);
$r2 = $anon->post('auth.login', ['username' => T::$ctx['admin_user'], 'password' => 'wrong-pass-123']);
T::denied($r, 401, 'مستخدم مش موجود → 401');
T::eq($r['error'], $r2['error'], 'نفس رسالة الخطأ لمستخدم مش موجود ولكلمة مرور غلط (مايكشفش أسماء المستخدمين)');

$admin = t_admin();
T::success($admin->get('users.list'), 'مدير الاختبار (المعمول بـ create-admin) دخل وشاف المستخدمين');
T::eq((int)($admin->get('auth.me')['data']['user']['must_change'] ?? -1), 0, 'create-admin --no-force-change مايطلبش تغيير كلمة المرور');

// ---------- سياسة كلمة المرور
$weak = ['short1a' => 'أقل من الحد الأدنى', '1234567890123' => 'أرقام بس', 'abcdefghijkl' => 'حروف بس', 'password123' => 'كلمة شائعة'];
foreach ($weak as $pw => $why) {
    T::ok(!$admin->post('users.save', ['username' => t_uid('w'), 'password' => $pw, 'name' => 'ضعيف', 'role' => 'user', 'perms' => [], 'active' => 1])['ok'], "رفض كلمة مرور ضعيفة ($why)");
}
$un = t_uid('same');
T::ok(!$admin->post('users.save', ['username' => $un, 'password' => $un . 'X12345', 'name' => 'ضعيف', 'role' => 'user', 'perms' => [], 'active' => 1])['ok'], 'رفض كلمة مرور فيها اسم المستخدم');

// ---------- مستخدم جديد: كلمة مرور مؤقتة لازم تتغير (على السيرفر)
$u = t_uid('nu');
$pw = 'Tmp-' . bin2hex(random_bytes(5)) . '1a';
$cr = $admin->post('users.save', ['username' => $u, 'password' => $pw, 'name' => 'موظف جديد', 'role' => 'user', 'perms' => ['pg_assets'], 'active' => 1]);
T::success($cr, 'إنشاء مستخدم بكلمة مرور قوية');
$uid = (int)($cr['data']['id'] ?? 0);
$c = new Client();
T::success($c->login($u, $pw), 'المستخدم الجديد دخل بكلمة المرور المؤقتة');
T::eq((int)($c->get('auth.me')['data']['user']['must_change'] ?? 0), 1, 'السيرفر بيقول لازم يغيّر كلمة المرور');
T::denied($c->get('items.list'), 403, 'قبل تغيير كلمة المرور المؤقتة: السيرفر بيرفض أي طلب تاني (403)');
T::ok(!$c->post('auth.change_password', ['old_password' => $pw, 'new_password' => $pw])['ok'], 'رفض إن الجديدة تبقى زي القديمة');
T::ok(!$c->post('auth.change_password', ['old_password' => 'wrong-' . $pw, 'new_password' => $pw . 'Z'])['ok'], 'رفض تغيير كلمة المرور بكلمة حالية غلط');
$pw2 = $pw . 'Z9';
T::success($c->post('auth.change_password', ['old_password' => $pw, 'new_password' => $pw2]), 'تغيير كلمة المرور المؤقتة');
$c->refresh();
T::success($c->get('items.list'), 'بعد التغيير: الطلبات اشتغلت');

// ---------- تغيير كلمة المرور بيقفل الجلسات التانية
$c2 = new Client();
T::success($c2->login($u, $pw2), 'نفس المستخدم دخل من جهاز تاني');
$pw3 = $pw2 . 'Q1';
T::success($c->post('auth.change_password', ['old_password' => $pw2, 'new_password' => $pw3]), 'غيّر كلمة المرور من الجهاز الأول');
$c->refresh();
T::denied($c2->get('items.list'), 401, 'الجهاز التاني اتقفلت جلسته بعد تغيير كلمة المرور');
T::success($c->get('items.list'), 'الجهاز اللي غيّر منه فضل شغّال');

// ---------- المدير يعيد تعيين كلمة المرور / يوقف الحساب → جلسات المستخدم بتقفل فورًا
$pw4 = 'Rst-' . bin2hex(random_bytes(5)) . '2b';
T::success($admin->post('users.save', ['id' => $uid, 'username' => $u, 'password' => $pw4, 'name' => 'موظف جديد', 'role' => 'user', 'perms' => ['pg_assets'], 'active' => 1]), 'المدير أعاد تعيين كلمة المرور');
T::denied($c->get('items.list'), 401, 'جلسة المستخدم اتقفلت بعد إعادة التعيين');
$c = new Client();
$c->login($u, $pw4);
T::denied($c->get('items.list'), 403, 'بعد إعادة التعيين: كلمة المرور مؤقتة ولازم تتغير تاني');
$c->post('auth.change_password', ['old_password' => $pw4, 'new_password' => $pw4 . 'K7']);
$c->refresh();
T::success($c->get('items.list'), 'رجع اشتغل بعد التغيير');
T::success($admin->post('users.set_active', ['id' => $uid, 'active' => 0]), 'المدير أوقف الحساب');
T::denied($c->get('items.list'), 401, 'الحساب الموقوف جلسته اتقفلت');
T::denied((new Client())->post('auth.login', ['username' => $u, 'password' => $pw4 . 'K7']), 401, 'الحساب الموقوف مايقدرش يدخل');
$admin->post('users.set_active', ['id' => $uid, 'active' => 1]);

// ---------- القفل بعد 5 محاولات خاطئة
[$tc, $tid, $tu, $tpw] = t_user(['pg_assets']);
$x = new Client();
for ($i = 0; $i < 5; $i++) {
    $x->post('auth.login', ['username' => $tu, 'password' => 'bad-pass-' . $i]);
}
$r = $x->post('auth.login', ['username' => $tu, 'password' => $tpw]);
T::denied($r, 429, 'بعد 5 محاولات خاطئة: الحساب اتقفل مؤقتًا حتى بكلمة المرور الصح (429)');
$log = $admin->get('log.list');
$hits = array_filter((array)($log['data'] ?? []), function ($l) use ($tu) { return is_array($l) && ($l['action'] ?? '') === 'محاولة دخول فاشلة' && strpos((string)$l['details'], $tu) === 0; });
T::ok(count($hits) >= 5, 'المحاولات الفاشلة متسجلة في سجل النشاط', 'لقيت ' . count($hits));

// ---------- CSRF وطريقة الطلب
T::denied($admin->post('users.save', ['username' => t_uid('c'), 'password' => 'Csrf-test-1234', 'name' => 'x', 'role' => 'user', 'perms' => []], 'bad-token'), 419, 'طلب حفظ بتوكن CSRF غلط مرفوض (419)');
T::denied($admin->get('users.save', ['username' => 'x']), 405, 'إجراء حفظ بـ GET مرفوض (405)');

// ---------- التحقق بخطوتين
[$m, $mid, $mu, $mpw] = t_user(['pg_assets']);
$s = $m->post('auth.mfa_setup');
T::success($s, 'بدء إعداد التحقق بخطوتين');
$secret = $s['data']['secret'] ?? '';
T::ok(strlen($secret) >= 32 && strpos($s['data']['uri'] ?? '', 'otpauth://totp/') === 0, 'السر (Base32) ورابط otpauth رجعوا');
T::ok(!$m->post('auth.mfa_enable', ['password' => $mpw, 'code' => '000000'])['ok'] || t_totp($secret) === '000000', 'رمز غلط مايفعّلش');
T::ok(!$m->post('auth.mfa_enable', ['password' => 'wrong', 'code' => t_totp($secret)])['ok'], 'كلمة مرور غلط مايفعّلش');
T::success($m->post('auth.mfa_enable', ['password' => $mpw, 'code' => t_totp($secret)]), 'تفعيل بالرمز الصح وكلمة المرور');
$m->post('auth.logout');
$m2 = new Client();
$r = $m2->post('auth.login', ['username' => $mu, 'password' => $mpw]);
T::ok($r['ok'] && !empty($r['data']['mfa']), 'الدخول بكلمة المرور بيطلب الرمز (mfa=true)');
$m2->refresh();
T::ok(empty($m2->get('auth.me')['data']['user']) && !empty($m2->get('auth.me')['data']['mfa_pending']), 'قبل الرمز: لسه مش داخل');
T::denied($m2->get('items.list'), 401, 'قبل الرمز: مفيش وصول للبيانات');
T::ok(!$m2->post('auth.mfa', ['code' => '12345'])['ok'], 'رمز غلط مرفوض');
$code = t_totp($secret, 1);
T::success($m2->post('auth.mfa', ['code' => $code]), 'الرمز الصح دخّله');
$m2->refresh();
T::success($m2->get('items.list'), 'بعد الرمز: البيانات متاحة');
$m3 = new Client();
$m3->post('auth.login', ['username' => $mu, 'password' => $mpw]);
$m3->refresh();
T::ok(!$m3->post('auth.mfa', ['code' => $code])['ok'], 'نفس الرمز مايتستخدمش مرتين (منع الإعادة)');
$fresh = new Client();
T::denied($fresh->post('auth.mfa', ['code' => t_totp($secret)]), 401, 'إرسال رمز من غير ما يدخل كلمة المرور الأول مرفوض');
$ul = $admin->get('users.list');
$row = array_values(array_filter((array)$ul['data'], function ($x) use ($mid) { return (int)$x['id'] === $mid; }))[0] ?? [];
T::eq((int)($row['totp_enabled'] ?? 0), 1, 'قايمة المستخدمين بتبيّن إن التحقق مفعّل');
T::ok(!array_key_exists('totp_secret', $row) && !array_key_exists('password_hash', $row), 'قايمة المستخدمين مابترجعش السر ولا الـ hash');
T::success($admin->post('users.mfa_reset', ['id' => $mid]), 'المدير ألغى التحقق بخطوتين (موبايل ضايع)');
T::denied($m2->get('items.list'), 401, 'الإلغاء قفل جلسات المستخدم');
$m4 = new Client();
$r = $m4->post('auth.login', ['username' => $mu, 'password' => $mpw]);
T::ok($r['ok'] && empty($r['data']['mfa']), 'بعد الإلغاء: الدخول بكلمة المرور بس');
[$plain] = t_user(['pg_assets']);
T::denied($plain->post('users.mfa_reset', ['id' => $mid]), 403, 'مستخدم من غير صلاحية تعديل المستخدمين مايقدرش يلغي التحقق لغيره');

// ---------- الخروج
$m4->refresh();
$m4->post('auth.logout');
T::denied($m4->get('items.list'), 401, 'بعد الخروج الجلسة انتهت');

// ---------- ترويسات الأمان
$h = strtolower($anon->raw('index.php')['headers']);
T::ok(strpos($h, "content-security-policy: default-src 'self'") !== false, 'index.php عليها Content-Security-Policy');
T::ok(strpos($h, 'x-content-type-options: nosniff') !== false && strpos($h, 'x-frame-options: sameorigin') !== false, 'nosniff و X-Frame-Options');
$lr = (new Client())->post('auth.login', ['username' => $u, 'password' => $pw4 . 'K7']);
$ck = strtolower(implode("\n", preg_grep('/^set-cookie:/i', explode("\r\n", $lr['headers']))));
T::ok($ck !== '' && strpos($ck, 'httponly') !== false && strpos($ck, 'samesite=') !== false, 'كوكي الجلسة بعد الدخول HttpOnly و SameSite', $ck ?: 'مفيش Set-Cookie');
$h = strtolower($anon->raw('api.php?action=auth.me')['headers']);
T::ok(strpos($h, 'cache-control: no-store') !== false, 'ردود الـ API مابتتخزنش في الكاش (no-store)');
foreach (['config.local.php', 'data/custody.sqlite', 'tools/create-admin.php', 'tests/run.php'] as $p) {
    $r = $anon->raw($p);
    T::ok($r['code'] === 404 || $r['code'] === 403 || trim($r['body']) === '', "$p مايتقريش من المتصفح (الكود {$r['code']})", substr($r['body'], 0, 80));
}
