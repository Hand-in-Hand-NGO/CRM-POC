<?php
// اختبارات أمان على الـ API: حقن SQL، تعيين حقول محمية، تثبيت الجلسة، حقن المعادلات في CSV، الرفع، المسارات

$a = t_admin();

// ---------- حقن SQL في البحث والفلاتر
$payloads = ["' OR '1'='1", "' OR 1=1 -- ", "\" OR \"\"=\"", "1; DROP TABLE users; --", "') UNION SELECT username, password_hash FROM users -- ", "%' AND SLEEP(2) AND '%'='"];
$fails = [];
foreach ($payloads as $p) {
    foreach (['items.list' => ['q' => $p], 'custody.list' => ['q' => $p, 'department' => $p], 'employees.list' => ['q' => $p], 'pr.list' => ['view' => 'mine', 'q' => $p, 'status' => $p],
        'items.list ' => ['status' => $p, 'type' => $p, 'location' => $p, 'from' => $p]] as $act => $q) {
        $r = $a->get(trim($act), $q);
        if ($r['code'] >= 500 || $r['ms'] > 1800 || ($r['ok'] && is_array($r['data']) && count($r['data']) > 0 && strpos(json_encode($r['data']), 'password_hash') !== false)) {
            $fails[] = trim($act) . ' ← ' . $p . ' (' . $r['code'] . ', ' . round($r['ms']) . ' م.ث)';
        }
    }
}
T::ok(!$fails, 'حقن SQL في البحث والفلاتر (' . count($payloads) . ' أنماط × 5 إجراءات): مفيش خطأ ولا تأخير ولا تسريب', implode(' | ', $fails));
$r = $a->get('items.list', ['q' => "' OR '1'='1"]);
T::ok($r['ok'] && count((array)$r['data']) === 0, 'البحث بنص الحقن بيرجّع صفر نتايج (بيتعامل معاه كنص عادي)');
T::ok(t_find($a->get('users.list')['data'] ?? [], function ($u) { return $u['username'] === T::$ctx['admin_user']; }) !== null, 'جدول المستخدمين سليم بعد محاولات الحقن');
$r = $a->get('items.get', ['id' => '1 OR 1=1']);
T::ok($r['code'] < 500, 'رقم تعريفي فيه حقن بيتحول لرقم بس (الكود ' . $r['code'] . ')');

// ---------- تعيين حقول محمية (mass assignment)
[$c, $cid, $cu, $cpw] = t_user(['pg_assets']);
$r = $a->post('users.save', ['id' => $cid, 'username' => $cu, 'name' => 'اختبار حقول', 'role' => 'admin', 'perms' => ['pg_assets'], 'active' => 1,
    'password_hash' => '$2y$10$abcdefghijklmnopqrstuv', 'totp_enabled' => 1, 'sess_ver' => 99, 'must_change' => 0]);
$row = t_find($a->get('users.list')['data'] ?? [], function ($u) use ($cid) { return (int)$u['id'] === $cid; });
T::ok(($row['totp_enabled'] ?? 1) == 0, 'حقول زي totp_enabled / sess_ver / password_hash مابتتغيرش من الطلب');
T::ok((new Client())->login($cu, $cpw)['ok'], 'كلمة المرور زي ما هي (password_hash اتجاهل)');

// ---------- تثبيت الجلسة: رقم الجلسة بيتغير عند الدخول
$x = new Client();
$before = implode(';', array_map(function ($l) { return explode("\t", $l)[6] ?? ''; }, $x->cookies()));
$x->login($cu, $cpw);
$after = implode(';', array_map(function ($l) { return explode("\t", $l)[6] ?? ''; }, $x->cookies()));
T::ok($before !== '' && $before !== $after, 'رقم الجلسة اتغير بعد الدخول (منع تثبيت الجلسة)');

// ---------- حقن المعادلات في التصدير
$D = T::$ctx['dept'] ?? 0;
if ($D) {
    $e = $a->post('hr.hire', ['name' => '=HYPERLINK("http://evil.example","اضغط")', 'dept_id' => $D, 'title' => '+SUM(1,2)']);
    $sn = 'XS' . strtoupper(bin2hex(random_bytes(3)));
    $it = $a->post('items.save', ['type' => 'laptop', 'item_condition' => 'جيد', 'location' => '=1+1', 'notes' => '@SUM(A1)', 'specs' => ['brand' => 'Dell', 'model' => 'X', 'serial_no' => $sn]]);
    $csv = $a->raw('api.php?action=export&what=items')['body'];
    $line = t_find(array_map('str_getcsv', explode("\n", $csv)), function ($row) use ($sn) { return in_array($sn, $row, true) || strpos(implode(',', $row), $sn) !== false; });
    $risky = $line ? array_filter($line, function ($v) { return preg_match('/^[=+@]/', $v) && strpos($v, '="') !== 0; }) : ['لم يُعثر على السطر'];
    T::ok(!$risky, 'تصدير CSV: الخانات اللي بتبدأ بـ = أو @ اتحيّدت (مابتتنفذش كمعادلة)', implode(' | ', $risky));
}

// ---------- الرفع
$big = sys_get_temp_dir() . '/hih-big-' . bin2hex(random_bytes(3)) . '.pdf';
$fh = fopen($big, 'w');
fwrite($fh, "%PDF-1.4\n");
fwrite($fh, str_repeat('0', 16 * 1048576));
fclose($fh);
T::$ctx['tmp_files'][] = $big;
$E1 = T::$ctx['emp1'] ?? 0;
$r = $a->upload('hr.doc_upload', ['employee_id' => $E1, 'kind' => 'أخرى'], ['file' => [$big, 'application/pdf', 'big.pdf']]);
T::ok(!$r['ok'] && $r['code'] < 500, 'ملف أكبر من الحد (16 م.ب) اترفض برسالة واضحة (الكود ' . $r['code'] . ')', $r['error'] ?? '');
$r = $a->upload('hr.doc_upload', ['employee_id' => $E1, 'kind' => 'أخرى'], ['file' => [t_file("GIF89a<?php system(\$_GET['c']); ?>", 'jpg'), 'image/jpeg', '../../shell.php.jpg']]);
T::ok(!$r['ok'], 'ملف PHP متنكر في صورة GIF/JPG اترفض');

// ---------- المسارات والرموز
$r = $a->raw('api.php?action=data.import_report&sys=assets&token=' . rawurlencode('../../config.local'));
T::ok($r['code'] >= 400 && $r['code'] < 500 && strpos($r['body'], "'pass'") === false, 'رمز تقرير الاستيراد فيه ../ مرفوض (الكود ' . $r['code'] . ')');
$r = $a->raw('api.php?action=hr.file&kind=../../config&id=1');
T::ok($r['code'] >= 400 && strpos($r['body'], '<?php') === false, 'نوع ملف غير معروف في hr.file مرفوض');
foreach (['data/', 'tools/', 'tests/', 'assets/../config.php', '.git/HEAD'] as $p) {
    $r = (new Client())->raw($p);
    T::ok($r['code'] !== 200 || (strpos($r['body'], 'Index of') === false && strpos($r['body'], '<?php') === false && strpos($r['body'], 'ref:') === false), "$p مايعرضش محتوى (الكود {$r['code']})");
}

// ---------- رسائل الخطأ مابتكشفش تفاصيل السيرفر
$r = $a->post('items.save', ['id' => 'abc', 'type' => str_repeat('x', 5000)]);
T::ok(strpos((string)$r['error'], 'SQLSTATE') === false && strpos((string)$r['error'], '.php') === false, 'رسائل الخطأ مافيهاش SQL ولا مسارات ملفات');

// ---------- وقت رد الدخول مابيكشفش إذا كان اسم المستخدم موجود (نفس خوارزمية الـ hash للمستخدم الوهمي)
[, , $tu] = t_user(['pg_home']);
$timeLogin = function ($user) {
    $best = INF;
    for ($i = 0; $i < 3; $i++) {   // 3 محاولات بس (أقل من حد قفل الحساب)
        $c = new Client();
        $t = microtime(true);
        $c->post('auth.login', ['username' => $user, 'password' => 'Wrong-pass-123']);
        $best = min($best, microtime(true) - $t);
    }
    return $best;
};
$tKnown = $timeLogin($tu);
$tUnknown = $timeLogin('nobody_' . bin2hex(random_bytes(4)));
$ratio = $tUnknown / max($tKnown, 0.0001);
T::ok($ratio > 0.5 && $ratio < 2, 'وقت رفض الدخول متقارب لاسم موجود واسم مش موجود', sprintf('موجود %.0f م.ث / مش موجود %.0f م.ث', $tKnown * 1000, $tUnknown * 1000));
