<?php
// مشغّل الاختبارات الآلية (API + الصلاحيات + التزامن + الأداء) على سيرفر شغّال وقاعدة فاضية
//
//   php tests/run.php --base http://127.0.0.1:8109 --yes-blank-test-db [--only auth,perms] [--report tests/report.md]
//   على Docker: --base https://localhost:8443 --cacert deploy/certs/fullchain.pem --exec "docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec -T app"
//
// شروط الأمان: بيشتغل من سطر الأوامر بس، وبيرفض يكمّل لو القاعدة فيها مستخدمين (يعني مش قاعدة اختبار فاضية).
// أول مدير بيتعمل بأداة tools/create-admin.php نفسها (نفس طريقة التشغيل الحقيقي)، فلازم السكربت يشتغل
// من نفس نسخة الكود ونفس config.local.php بتوع السيرفر اللي بيتم اختباره.

require __DIR__ . '/framework.php';

$opt = getopt('', ['base:', 'yes-blank-test-db', 'only:', 'report:', 'app-dir:', 'cacert:', 'exec:']);
T::$base = rtrim($opt['base'] ?? 'http://127.0.0.1:8000', '/');
T::$appDir = realpath($opt['app-dir'] ?? dirname(__DIR__));
T::$cainfo = isset($opt['cacert']) ? realpath($opt['cacert']) : '';
T::$exec = isset($opt['exec']) ? preg_split('/\s+/', trim($opt['exec'])) : [];
if (!isset($opt['yes-blank-test-db'])) {
    fwrite(STDERR, "الاختبارات بتكتب بيانات. شغّلها على قاعدة اختبار فاضية بس، وأكّد بـ --yes-blank-test-db\n");
    exit(2);
}

$probe = new Client();
$me = $probe->get('auth.me');
if (!$me['ok']) {
    fwrite(STDERR, 'السيرفر مش بيرد على ' . T::$base . ': ' . ($me['error'] ?? $me['code']) . "\n");
    exit(2);
}
if (empty($me['data']['setup_needed'])) {
    fwrite(STDERR, "القاعدة فيها مستخدمين بالفعل — رفض التشغيل حفاظًا على البيانات. استخدم قاعدة اختبار جديدة فاضية.\n");
    exit(2);
}

// أول مدير بنفس أداة التشغيل الحقيقي
T::$ctx['admin_user'] = 'qa_admin';
T::$ctx['admin_pass'] = 'Qa-' . bin2hex(random_bytes(8)) . '7z';
[$code, $out] = t_tool('create-admin.php', ['--username', T::$ctx['admin_user'], '--name', 'مدير الاختبار', '--password-stdin', '--no-force-change'], T::$ctx['admin_pass'] . "\n");
if ($code !== 0) {
    fwrite(STDERR, "create-admin فشل:\n$out\n");
    exit(2);
}

$cases = glob(__DIR__ . '/cases/*.php');
sort($cases);
$only = isset($opt['only']) ? explode(',', $opt['only']) : null;
$started = microtime(true);
foreach ($cases as $f) {
    $name = preg_replace('/^\d+_/', '', basename($f, '.php'));
    if ($only && !in_array($name, $only, true)) {
        continue;
    }
    T::$case = $name;
    echo "\n\033[1m■ $name\033[0m\n";
    try {
        require $f;
    } catch (Throwable $e) {
        T::ok(false, 'الملف اتوقف بخطأ غير متوقع', $e->getMessage() . ' @ ' . basename($e->getFile()) . ':' . $e->getLine());
    }
}
T::$case = 'server';
T::ok(empty(T::$ctx['server_errors']), 'مفيش ولا رد 500 من السيرفر طول الاختبارات', implode(' | ', array_slice(T::$ctx['server_errors'] ?? [], 0, 10)));

$total = count(T::$results);
$fail = count(array_filter(T::$results, function ($r) { return !$r[2]; }));
$secs = round(microtime(true) - $started, 1);
echo "\n" . ($fail ? "\033[31m" : "\033[32m") . "النتيجة: " . ($total - $fail) . " نجح / $fail فشل من $total — {$secs} ث\033[0m\n";

if (!empty($opt['report'])) {
    $driver = $me['data']['db_driver'] ?? '';
    $md = "# نتيجة الاختبارات الآلية\n\n- التاريخ: " . date('Y-m-d H:i') . "\n- السيرفر: " . T::$base . "\n- PHP: " . PHP_VERSION . "\n- الإجمالي: $total — نجح " . ($total - $fail) . " — فشل $fail — المدة {$secs} ث\n\n";
    $by = [];
    foreach (T::$results as $r) {
        $by[$r[0]][] = $r;
    }
    foreach ($by as $case => $rows) {
        $md .= "## $case\n\n| | الاختبار | ملاحظة |\n|---|---|---|\n";
        foreach ($rows as $r) {
            $md .= '| ' . ($r[2] ? '✅' : '❌') . ' | ' . str_replace('|', '\|', $r[1]) . ' | ' . str_replace(['|', "\n"], ['\|', ' '], $r[3]) . " |\n";
        }
        $md .= "\n";
    }
    if (!empty(T::$ctx['perf'])) {
        $md .= "## الأداء\n\n| العملية | العدد | المتوسط (م.ث) | p95 (م.ث) | الأقصى (م.ث) |\n|---|---|---|---|---|\n";
        foreach (T::$ctx['perf'] as $k => $v) {
            $md .= "| $k | {$v['n']} | {$v['avg']} | {$v['p95']} | {$v['max']} |\n";
        }
    }
    file_put_contents($opt['report'], $md);
    echo "التقرير: {$opt['report']}\n";
}
exit($fail ? 1 : 0);
