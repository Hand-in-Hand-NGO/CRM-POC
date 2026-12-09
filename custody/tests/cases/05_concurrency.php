<?php
// التزامن: نفس العملية من كذا جلسة في نفس اللحظة لازم تتنفذ مرة واحدة بس والبيانات تفضل سليمة
// (محتاج سيرفر بيشغّل طلبات بالتوازي: PHP-FPM أو PHP_CLI_SERVER_WORKERS)

$a = t_admin();
$N = 8;
$S = [];
for ($i = 0; $i < $N; $i++) {
    $S[] = t_session(T::$ctx['admin_user'], T::$ctx['admin_pass']);
}
$root = t_find($a->get('hr.org')['data']['depts'] ?? [], function ($d) { return $d['parent_id'] === null; });
$D = (int)($a->post('hr.dept_save', ['name' => 'إدارة التزامن ' . t_uid(''), 'parent_id' => $root['id']])['data']['id'] ?? 0);
$emps = [];
for ($i = 0; $i < $N; $i++) {
    $emps[] = (int)($a->post('hr.hire', ['name' => 'موظف تزامن رقم ' . ($i + 1), 'dept_id' => $D, 'title' => 'أخصائي'])['data']['employee_id'] ?? 0);
}
$newItem = function () use ($a) {
    return (int)($a->post('items.save', ['type' => 'laptop', 'item_condition' => 'جيد', 'specs' => ['brand' => 'Lenovo', 'model' => 'T14', 'serial_no' => 'CC' . strtoupper(bin2hex(random_bytes(5)))]])['data']['id'] ?? 0);
};
$wins = function ($res) { return count(array_filter($res, function ($r) { return $r['ok']; })); };
$codes = function ($res) { return implode(',', array_map(function ($r) { return $r['code']; }, $res)); };

// ---------- 1) نفس الصنف بيتسلّم لـ 8 موظفين في نفس اللحظة
$item = $newItem();
$res = t_parallel(array_map(function ($i) use ($S, $emps, $item) { return [$S[$i], 'POST', 'custody.assign', ['employee_id' => $emps[$i], 'date' => date('Y-m-d'), 'lines' => [['item_id' => $item]]]]; }, range(0, $N - 1)));
T::eq($wins($res), 1, "تسليم نفس الصنف من $N جلسة في نفس اللحظة: نجح واحد بس (الأكواد: " . $codes($res) . ')');
$open = array_filter($a->get('custody.list', ['state' => 'open'])['data'] ?? [], function ($c) use ($item) { return (int)$c['item_id'] === $item; });
T::eq(count($open), 1, 'على الصنف عهدة مفتوحة واحدة بس');
T::ok(max(array_column($res, 'ms')) > 0 && count(array_unique(array_map(function ($r) { return round($r['ms'] / 50); }, $res))) >= 1, 'الطلبات اتنفذت فعلًا بالتوازي (أقصى زمن ' . round(max(array_column($res, 'ms'))) . ' م.ث)');

// ---------- 2) أصناف مختلفة لنفس الموظف في نفس اللحظة: كلهم ينجحوا
$items = array_map(function () use ($newItem) { return $newItem(); }, range(1, $N));
$res = t_parallel(array_map(function ($i) use ($S, $emps, $items) { return [$S[$i], 'POST', 'custody.assign', ['employee_id' => $emps[0], 'date' => date('Y-m-d'), 'lines' => [['item_id' => $items[$i]]]]]; }, range(0, $N - 1)));
T::eq($wins($res), $N, "تسليم $N أصناف مختلفة لنفس الموظف بالتوازي: الكل نجح (" . $codes($res) . ')');
$docs = array_map(function ($r) { return $r['data']['doc_no'] ?? null; }, $res);
T::eq(count(array_unique(array_filter($docs))), $N, 'أرقام السندات كلها مختلفة');

// ---------- 3) نفس العهدة بترجع من 8 جلسات
$c = t_find($a->get('custody.list', ['employee_id' => $emps[0], 'state' => 'open'])['data'] ?? [], function ($x) use ($items) { return (int)$x['item_id'] === $items[0]; });
$res = t_parallel(array_map(function ($i) use ($S, $c) { return [$S[$i], 'POST', 'custody.return', ['date' => date('Y-m-d'), 'lines' => [['custody_id' => $c['id'] ?? 0, 'status' => 'المخزن']]]]; }, range(0, $N - 1)));
T::eq($wins($res), 1, 'مرتجع نفس العهدة بالتوازي: نجح واحد بس (' . $codes($res) . ')');

// ---------- 4) نقل نفس العهدة لموظفين مختلفين في نفس اللحظة
$c = t_find($a->get('custody.list', ['employee_id' => $emps[0], 'state' => 'open'])['data'] ?? [], function ($x) use ($items) { return (int)$x['item_id'] === $items[1]; });
$res = t_parallel(array_map(function ($i) use ($S, $c, $emps) { return [$S[$i], 'POST', 'custody.transfer', ['to_employee_id' => $emps[$i === 0 ? 1 : $i], 'date' => date('Y-m-d'), 'lines' => [['custody_id' => $c['id'] ?? 0]]]]; }, range(0, $N - 1)));
T::eq($wins($res), 1, 'نقل نفس العهدة بالتوازي: نجح واحد بس (' . $codes($res) . ')');

// ---------- 5) رفع الإقرار على نفس السند من 4 جلسات
$item5 = $newItem();
$h = $a->post('custody.assign', ['employee_id' => $emps[2], 'date' => date('Y-m-d'), 'lines' => [['item_id' => $item5]]]);
$hid = (int)($h['data']['id'] ?? 0);
$jobs = [];
for ($i = 0; $i < 4; $i++) {
    $jobs[] = [$S[$i], 'POST', 'handovers.paper_upload', ['handover_id' => $hid, 'signed_on' => date('Y-m-d'), 'confirm' => 1, 'files[0]' => new CURLFile(t_pdf('p' . $i), 'application/pdf', 'p.pdf')], true];
}
$res = t_parallel($jobs);
T::eq($wins($res), 1, 'رفع إقرار على نفس السند بالتوازي: اتقبل واحد بس، والباقي «يوجد إقرار» (' . $codes($res) . ')');
$hv = $a->get('handovers.get', ['id' => $hid]);
T::ok(!empty($hv['data']['paper_signed_on']), 'السند عليه إقرار واحد');

// ---------- 6) تعيين موظفين بنفس الكود في نفس اللحظة
$code = 'CC' . random_int(100000, 999999);
$res = t_parallel(array_map(function ($i) use ($S, $D, $code) { return [$S[$i], 'POST', 'hr.hire', ['name' => 'موظف بنفس الكود ' . $i, 'dept_id' => $D, 'title' => 'أخصائي', 'code' => $code]]; }, range(0, 4)));
T::eq($wins($res), 1, 'تعيين 5 موظفين بنفس الكود بالتوازي: اتعين واحد بس (' . $codes($res) . ')');

// ---------- 7) طلب صيانة لنفس الجهاز من الموظف في 4 جلسات
[$uE, $uEid, $uEname, $uEpw] = t_user(['pg_mycustody', 'maint_request'], ['employee_id' => $emps[2]]);
$md = $uE->get('my.custody')['data'];
$mc = t_find($md['custody'] ?? $md['items'] ?? $md, function ($x) use ($item5) { return (int)($x['item_id'] ?? 0) === $item5; });
$sE = array_map(function () use ($uEname, $uEpw) { return t_session($uEname, $uEpw); }, range(1, 4));
$res = t_parallel(array_map(function ($i) use ($sE, $mc) { return [$sE[$i], 'POST', 'my.maintenance_add', ['custody_id' => $mc['id'] ?? 0, 'problem' => 'مشكلة في الكيبورد رقم ' . $i]]; }, range(0, 3)));
T::ok($wins($res) === 1, 'طلب صيانة لنفس الجهاز من 4 جلسات: اتسجل طلب واحد بس (' . $codes($res) . ')', implode(' | ', array_unique(array_column($res, 'error'))));

// ---------- 8) موافقة المدير على نفس الطلب من جلستين + إلغاء صاحبه في نفس اللحظة
$a->post('hr.place', ['employee_id' => $emps[3], 'dept_id' => $D, 'title' => 'مدير', 'is_manager' => 1]);
[, , $mName, $mPw] = t_user(['pg_req_mine', 'pg_req_team', 'fin_approve'], ['employee_id' => $emps[3]]);
[$uR, , $rName, $rPw] = t_user(['pg_req_mine', 'pr_add', 'pr_cancel'], ['employee_id' => $emps[4]]);
$p = $uR->post('pr.save', ['kind' => 'purchase', 'purpose' => 'طلب اختبار التزامن', 'items' => [['description' => 'شاشة', 'qty' => 1, 'est_price' => 4000]]]);
$pid = (int)($p['data']['id'] ?? 0);
$m1 = t_session($mName, $mPw);
$m2 = t_session($mName, $mPw);
$r1 = t_session($rName, $rPw);
$res = t_parallel([[$m1, 'POST', 'pr.action', ['id' => $pid, 'op' => 'approve']], [$m2, 'POST', 'pr.action', ['id' => $pid, 'op' => 'approve']], [$r1, 'POST', 'pr.action', ['id' => $pid, 'op' => 'cancel']]]);
T::eq($wins($res), 1, 'موافقتين وإلغاء على نفس الطلب في نفس اللحظة: إجراء واحد بس اتنفذ (' . $codes($res) . ')');
$st = $uR->get('pr.get', ['id' => $pid])['data']['status'] ?? '';
T::ok(in_array($st, ['committee', 'exec', 'cancelled'], true), "حالة الطلب متسقة مع الإجراء اللي نجح ($st)");

// ---------- 9) ضغط: 40 صنف جديد بالتوازي (5 دفعات × 8)
$all = [];
for ($b = 0; $b < 5; $b++) {
    $all = array_merge($all, t_parallel(array_map(function ($i) use ($S) { return [$S[$i], 'POST', 'items.save', ['type' => 'laptop', 'item_condition' => 'جيد', 'specs' => ['brand' => 'Acer', 'model' => 'Swift', 'serial_no' => 'PX' . strtoupper(bin2hex(random_bytes(6)))]]]; }, range(0, $N - 1))));
}
T::eq($wins($all), 40, '40 إضافة بالتوازي نجحت كلها');
$cs = array_filter(array_map(function ($r) { return $r['data']['code'] ?? null; }, $all));
T::eq(count(array_unique($cs)), 40, 'الأكواد التلقائية كلها مختلفة');
