<?php
// الأداء: حجم بيانات واقعي (2000 أصل، 300 موظف، 800 سند تسليم) وقياس زمن الشاشات الأساسية
// الحدود هنا متساهلة (سيرفر اختبار)، والأرقام الفعلية بتتكتب في التقرير

$a = t_admin();
$N = 8;
$S = array_map(function () { return t_session(T::$ctx['admin_user'], T::$ctx['admin_pass']); }, range(1, $N));
$batch = function (array $jobs) use ($S, $N) {
    $out = [];
    foreach (array_chunk($jobs, $N) as $chunk) {
        $out = array_merge($out, t_parallel(array_map(function ($j, $i) use ($S) { return array_merge([$S[$i]], $j); }, $chunk, array_keys($chunk))));
    }
    return $out;
};
$ok = function ($res) { return count(array_filter($res, function ($r) { return $r['ok']; })); };
$t0 = microtime(true);

$root = t_find($a->get('hr.org')['data']['depts'] ?? [], function ($d) { return $d['parent_id'] === null; });
$depts = [];
for ($i = 1; $i <= 10; $i++) {
    $depts[] = (int)($a->post('hr.dept_save', ['name' => 'إدارة أداء ' . $i . ' ' . t_uid(''), 'parent_id' => $root['id']])['data']['id'] ?? 0);
}
$res = $batch(array_map(function ($i) use ($depts) { return ['POST', 'hr.hire', ['name' => 'موظف حجم بيانات رقم ' . $i, 'dept_id' => $depts[$i % 10], 'title' => 'أخصائي', 'code' => 'PF' . $i . random_int(100, 999)]]; }, range(1, 300)));
$emps = array_values(array_filter(array_map(function ($r) { return $r['data']['employee_id'] ?? null; }, $res)));
T::eq(count($emps), 300, 'تعيين 300 موظف');
$res = $batch(array_map(function ($i) { return ['POST', 'items.save', ['type' => 'laptop', 'item_condition' => 'جيد', 'value' => random_int(8000, 40000), 'location' => 'فرع ' . ($i % 7),
    'specs' => ['brand' => ['Dell', 'HP', 'Lenovo', 'Acer'][$i % 4], 'model' => 'M' . ($i % 30), 'serial_no' => 'PF' . $i . strtoupper(bin2hex(random_bytes(4)))]]]; }, range(1, 2000)));
$items = array_values(array_filter(array_map(function ($r) { return $r['data']['id'] ?? null; }, $res)));
T::eq(count($items), 2000, 'إضافة 2000 أصل');
$res = $batch(array_map(function ($i) use ($emps, $items) { return ['POST', 'custody.assign', ['employee_id' => $emps[$i % 300], 'date' => date('Y-m-d'), 'lines' => [['item_id' => $items[$i]]]]]; }, range(0, 799)));
T::eq($ok($res), 800, '800 سند تسليم');
T::$ctx['perf_seed_secs'] = round(microtime(true) - $t0, 1);
T::ok(true, 'زمن تجهيز البيانات: ' . T::$ctx['perf_seed_secs'] . ' ث (طلبات API حقيقية، 8 بالتوازي)');

// ---------- قياس الشاشات (20 مرة لكل واحدة)
$measure = function ($label, $act, $q = []) use ($a) {
    $ts = [];
    for ($i = 0; $i < 20; $i++) {
        $r = $a->get($act, $q);
        if (!$r['ok']) {
            T::ok(false, "$label شغّال", $r['error'] ?? '');
            return null;
        }
        $ts[] = $r['ms'];
    }
    sort($ts);
    $v = ['n' => 20, 'avg' => round(array_sum($ts) / 20), 'p95' => round($ts[18]), 'max' => round(end($ts))];
    T::$ctx['perf'][$label] = $v;
    return $v;
};
$lists = [
    'قايمة الأصول (2000)' => ['items.list', []], 'بحث في الأصول' => ['items.list', ['q' => 'Dell']], 'العهد' => ['custody.list', []], 'السندات' => ['handovers.list', []],
    'لوحة المتابعة' => ['dashboard', []], 'عدادات الحالات' => ['items.status_counts', []], 'الموظفين (300)' => ['employees.list', []], 'الهيكل التنظيمي' => ['hr.org', []],
    'سجل العمليات' => ['log.list', []], 'الطلبات' => ['pr.list', ['view' => 'committee']], 'تنبيهات الـ HR' => ['hr.link_alerts', []],
];
foreach ($lists as $label => [$act, $q]) {
    $v = $measure($label, $act, $q);
    if ($v) {
        T::ok($v['p95'] < 2500, "$label: متوسط {$v['avg']} م.ث — p95 {$v['p95']} م.ث", 'أبطأ من 2.5 ث');
    }
}
$t = microtime(true);
$csv = $a->raw('api.php?action=export&what=items');
$ms = round((microtime(true) - $t) * 1000);
T::$ctx['perf']['تصدير CSV للأصول'] = ['n' => 1, 'avg' => $ms, 'p95' => $ms, 'max' => $ms];
T::ok($csv['code'] === 200 && substr_count($csv['body'], "\n") > 2000, "تصدير CSV لـ 2000 أصل: $ms م.ث");
$t = microtime(true);
$x = $a->raw('api.php?action=data.export&sys=assets');
$ms = round((microtime(true) - $t) * 1000);
T::$ctx['perf']['تصدير Excel كامل للأصول'] = ['n' => 1, 'avg' => $ms, 'p95' => $ms, 'max' => $ms];
T::ok($x['code'] === 200 && substr($x['body'], 0, 2) === 'PK', "تصدير Excel كامل للأصول: $ms م.ث");

// ---------- حمل متوازي: 8 مستخدمين × 10 طلبات قراءة
$t = microtime(true);
$all = [];
for ($r = 0; $r < 10; $r++) {
    $all = array_merge($all, t_parallel(array_map(function ($i) use ($S) { return [$S[$i], 'GET', ['items.list', 'custody.list', 'dashboard', 'employees.list'][$i % 4]]; }, range(0, $N - 1))));
}
$secs = microtime(true) - $t;
$ts = array_column($all, 'ms');
sort($ts);
T::$ctx['perf']['حمل متوازي (8 جلسات × 10)'] = ['n' => count($ts), 'avg' => round(array_sum($ts) / count($ts)), 'p95' => round($ts[(int)(count($ts) * 0.95) - 1]), 'max' => round(end($ts))];
T::ok($ok($all) === 80, '80 طلب قراءة متوازي نجحوا كلهم — ' . round(80 / $secs, 1) . ' طلب/ث');
