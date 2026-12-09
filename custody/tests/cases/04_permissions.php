<?php
// الصلاحيات على السيرفر: مستخدم من غير ولا صلاحية بيجرب كل إجراءات الـ API، وكل صلاحية صفحة بتفتح صفحتها بس

$a = t_admin();
[$none, $noneId] = t_user([]);

// الإجراءات اللي أي مستخدم داخل يقدر يستخدمها لحسابه هو (مش بيانات حد تاني)
$self = ['auth.me', 'auth.session', 'auth.logout', 'auth.change_password', 'auth.mfa_setup', 'auth.mfa_enable', 'auth.mfa_disable', 'auth.login', 'auth.mfa',
    'auth.stop_impersonation', 'sync.version', 'lookups', 'req.counts'];
$src = file_get_contents(T::$appDir . '/api.php');
preg_match_all("/case '([a-z_]+(?:\\.[a-z_]+)*)':/", $src, $m);
$actions = array_values(array_unique(array_diff($m[1], $self)));
sort($actions);
$gets = ['dashboard', 'lookups', 'employees.list', 'employees.get', 'items.list', 'items.get', 'items.status_counts', 'custody.list', 'handovers.list', 'handovers.get', 'users.list', 'log.list', 'export',
    'items.ref_options', 'types.list', 'my.custody', 'maint.list', 'titles.list', 'pr.list', 'pr.get', 'pr.file', 'users.employee_options', 'hr.org', 'hr.profile', 'hr.user_options', 'hr.file',
    'handovers.scan_file', 'data.export', 'data.template', 'data.import_report', 'fin.settings', 'maint.review_list', 'fin.filter_options', 'hr.link_alerts'];
$params = ['id' => 1, 'view' => 'mine', 'sys' => 'assets', 'what' => 'items', 'employee_id' => 1, 'kind' => 'contract'];
$leaks = [];
foreach ($actions as $act) {
    $r = in_array($act, $gets, true) ? $none->get($act, $params) : $none->post($act, $params);
    // المقبول: 403 (مفيش صلاحية)، أو 404 لطلب/ملف مش بتاعه (مايكشفش إنه موجود)
    if (!in_array($r['code'], [403, 404], true)) {
        $leaks[] = "$act → {$r['code']}" . ($r['ok'] ? ' (نجح!)' : ' ' . mb_substr((string)$r['error'], 0, 60));
    }
}
T::ok(!$leaks, 'مستخدم من غير صلاحيات اترفض في كل الـ ' . count($actions) . ' إجراء (403/404)', implode(' | ', $leaks));
T::ok(($none->get('auth.me')['data']['user']['id'] ?? 0) == $noneId, 'نفس المستخدم يقدر يشوف حسابه هو');

// ---------- كل صفحة بصلاحيتها
$pages = [
    'pg_dashboard' => ['dashboard', []], 'pg_assets' => ['items.list', []], 'pg_users' => ['users.list', []], 'pg_log' => ['log.list', []],
    'pg_titles' => ['titles.list', []], 'pg_hrorg' => ['hr.org', []], 'pg_req_mine' => ['pr.list', ['view' => 'mine']], 'pg_req_team' => ['pr.list', ['view' => 'team']],
    'pg_req_committee' => ['pr.list', ['view' => 'committee']], 'pg_req_exec' => ['pr.list', ['view' => 'exec', 'kind' => 'purchase']], 'pg_finsettings' => ['fin.settings', []],
];
$probe = ['items.save' => ['type' => 'laptop'], 'users.save' => ['username' => 'zz'], 'hr.dept_save' => ['name' => 'x'], 'custody.assign' => ['employee_id' => 1], 'fin.settings_save' => [], 'titles.save' => ['name' => 'x']];
foreach ($pages as $perm => [$act, $q]) {
    [$c] = t_user($perm === 'pg_req_exec' ? [$perm, 'exec_purchase'] : [$perm]); // صفحة التنفيذ محتاجة صلاحية التبويب كمان
    $r = $c->get($act, $q);
    T::ok($r['ok'], "صلاحية «{$perm}» بتفتح $act", $r['error'] ?? '');
    $bad = [];
    foreach ($probe as $pa => $pq) {
        if ($perm === 'pg_finsettings' && $pa === 'fin.settings_save') {
            continue; // دي صفحة الإعدادات نفسها
        }
        $pr = $c->post($pa, $pq);
        if ($pr['code'] !== 403) {
            $bad[] = "$pa → {$pr['code']}";
        }
    }
    T::ok(!$bad, "صلاحية «{$perm}» بس: مفيش أي حفظ تاني", implode(', ', $bad));
}

// ---------- صلاحيات الإجراءات: «تسليم» من غير «ارتجاع»
[$h] = t_user(['pg_assets', 'handover']);
T::denied($h->post('custody.return', ['lines' => [['custody_id' => 1]]]), 403, 'صلاحية التسليم بس: الارتجاع مرفوض');
T::denied($h->post('items.delete', ['id' => 1]), 403, 'صلاحية التسليم بس: حذف أصل مرفوض');
T::denied($h->post('items.set_status', ['id' => 1, 'status' => 'هالك']), 403, 'صلاحية التسليم بس: تغيير الحالة مرفوض');

// ---------- مستخدم عادي مايقدرش يرفع صلاحياته أو يعدّل مدير النظام
[$us, $usId] = t_user(['pg_users', 'user_save']);
$r = $us->post('users.save', ['id' => $usId, 'username' => 'x' . $usId, 'name' => 'رفع صلاحيات', 'role' => 'user', 'perms' => array_merge(['pg_users', 'user_save'], ['user_delete', 'pg_log']), 'active' => 1]);
$after = t_find($a->get('users.list')['data'] ?? [], function ($u) use ($usId) { return (int)$u['id'] === $usId; });
T::ok(!$r['ok'] || !in_array('user_delete', $after['perms'] ?? [], true), 'مستخدم «تعديل المستخدمين» مايقدرش يدّي نفسه صلاحيات مش عنده', $r['error'] ?? '');
$adminRow = t_find($a->get('users.list')['data'] ?? [], function ($u) { return $u['username'] === T::$ctx['admin_user']; });
$r = $us->post('users.save', ['id' => $adminRow['id'] ?? 0, 'username' => T::$ctx['admin_user'], 'name' => 'تعديل المدير', 'role' => 'user', 'perms' => [], 'active' => 1, 'password' => 'Hacked-12345x']);
T::ok(!$r['ok'], 'مستخدم أقل صلاحيات مايقدرش يعدّل/يغيّر كلمة مرور حساب عنده صلاحيات أكتر منه', $r['error'] ?? '');
T::ok((new Client())->login(T::$ctx['admin_user'], T::$ctx['admin_pass'])['ok'], 'كلمة مرور المدير زي ما هي');

// ---------- الدخول باسم مستخدم آخر: بصلاحيات المستخدم بس ومتسجل
[$imp, $impId] = t_user(['pg_users', 'user_impersonate', 'pg_assets']);
[$target, $targetId] = t_user(['pg_assets']);
T::success($imp->post('auth.impersonate', ['id' => $targetId]), 'الدخول باسم مستخدم آخر');
$imp->refresh();
T::denied($imp->get('users.list'), 403, 'أثناء الدخول باسمه: صلاحياته هو بس (مفيش المستخدمين)');
T::success($imp->get('items.list'), 'أثناء الدخول باسمه: الأصول متاحة زيه');
T::success($imp->post('auth.stop_impersonation'), 'الرجوع للحساب الأصلي');
$imp->refresh();
T::success($imp->get('users.list'), 'بعد الرجوع: صلاحياته الأصلية');
T::denied($imp->post('auth.impersonate', ['id' => $adminRow['id'] ?? 0]), 403, 'مايقدرش يدخل باسم حساب صلاحياته أعلى منه');
[$hi] = t_user(['pg_assets', 'pg_log']);
T::denied($imp->post('auth.impersonate', ['id' => (int)($a->get('users.list')['data'][count($a->get('users.list')['data']) - 1]['id'] ?? 0)]), 403, 'ولا باسم حساب عنده صلاحية مش عنده (سجل العمليات)');
