<?php
/*
 * نظام الـ HR: الهيكل التنظيمي (شجرة الإدارات)، وتسكين الموظفين ومرتباتهم وتأميناتهم،
 * والتعيين وإخلاء الطرف. مربوط بنفس جدول الموظفين، وبالعهد (التسليم والمرتجع بنفس مسار جاري التوقيع).
 */

// الموظف بيتعيّن "نشط" على طول من معالج التعيين (مفيش حالة "تحت التعيين")
const HR_STATUSES = ['نشط', 'إخلاء طرف', 'ترك العمل'];
const HR_OFFBOARD = [
    'account' => 'إغلاق حساب «عهدتي» وحسابات العمل (البريد الإلكتروني، النظام)',
    'handover' => 'تسليم العمل والملفات للمدير المباشر',
    'settlement' => 'التسوية المالية: آخر مرتب ورصيد الإجازات',
];
// أسباب إنهاء الخدمة الافتراضية، وبتتعدّل من «إعدادات الـ HR ← أسباب إنهاء الخدمة»
const HR_LEAVE_REASONS = ['استقالة', 'انتهاء العقد', 'إنهاء تعاقد من الجمعية', 'أخرى'];

function hr_leave_reasons()
{
    $r = json_decode((string)q_val("SELECT v FROM meta WHERE k = 'hr_leave_reasons'"), true);
    return is_array($r) && $r ? array_values($r) : HR_LEAVE_REASONS;
}

// نسب التأمين الاجتماعي والصحي من المرتب (بتتظبط من إعدادات الـ HR)
function hr_rates()
{
    $r = json_decode((string)q_val("SELECT v FROM meta WHERE k = 'hr_rates'"), true) ?: [];
    return ['social' => (float)($r['social'] ?? 18.75), 'health' => (float)($r['health'] ?? 4)];
}

// البونس السنوي = المرتب × عدد الشهور دي × نسبة التقييم
function hr_bonus_months()
{
    $v = json_decode((string)q_val("SELECT v FROM meta WHERE k = 'hr_bonus'"), true) ?: [];
    return (float)($v['months'] ?? 2);
}

// حوافز الشهر الحالي ومجموع حوافز السنة، وتقييم السنة الحالية لكل موظف
function hr_comp_maps()
{
    static $m = null;
    if ($m === null) {
        $month = substr(today(), 0, 7);
        $year = substr(today(), 0, 4);
        $m = ['month' => [], 'year' => [], 'eval' => []];
        foreach (q_all('SELECT employee_id, month, SUM(amount) AS s FROM employee_incentives WHERE month LIKE ? GROUP BY employee_id, month', [$year . '-%']) as $r) {
            $id = (int)$r['employee_id'];
            $m['year'][$id] = ($m['year'][$id] ?? 0) + (float)$r['s'];
            if ($r['month'] === $month) {
                $m['month'][$id] = (float)$r['s'];
            }
        }
        foreach (q_all('SELECT employee_id, pct FROM employee_evaluations WHERE year = ?', [(int)$year]) as $r) {
            $m['eval'][(int)$r['employee_id']] = (float)$r['pct'];
        }
    }
    return $m;
}

function hr_json($v)
{
    return json_decode((string)$v, true) ?: [];
}

function hr_employee($id)
{
    $e = q_one('SELECT * FROM employees WHERE id = ?', [(int)$id]);
    if (!$e) {
        fail('الموظف غير موجود', 404);
    }
    return $e;
}

function hr_dept($id)
{
    return q_one('SELECT * FROM departments WHERE id = ?', [(int)$id]);
}

// الإدارة وكل الأقسام اللي تحتها
function hr_subtree($id)
{
    $out = [(int)$id];
    foreach (q_all('SELECT id FROM departments WHERE parent_id = ?', [(int)$id]) as $k) {
        $out = array_merge($out, hr_subtree($k['id']));
    }
    return $out;
}

// نطاق المدير: الإدارات اللي هو مديرها وكل اللي تحتها (null = يشوف الكل، زي الـ HR)
function team_dept_ids()
{
    if (can('hr_place')) {
        return null;
    }
    $u = current_user();
    if (empty($u['employee_id'])) {
        return [];
    }
    $out = [];
    foreach (q_all('SELECT dept_id FROM employees WHERE id = ? AND is_manager = 1 AND dept_id IS NOT NULL AND active = 1', [$u['employee_id']]) as $r) {
        $out = array_merge($out, hr_subtree($r['dept_id']));
    }
    return array_values(array_unique($out));
}

// الموظفين اللي المستخدم يقدر يشوفهم: نفسه + اللي تحته في الهيكل (null = الكل)
function team_employee_ids()
{
    if (can('system') || can('hr_place')) {
        return null;
    }
    $u = current_user();
    $ids = $u['employee_id'] ? [(int)$u['employee_id']] : [];
    $depts = team_dept_ids();
    if ($depts) {
        $ph = implode(',', array_fill(0, count($depts), '?'));
        $ids = array_merge($ids, array_map('intval', array_column(q_all("SELECT id FROM employees WHERE dept_id IN ($ph)", $depts), 'id')));
    }
    return array_values(array_unique($ids));
}

function need_team_employee($employeeId)
{
    $ids = team_employee_ids();
    if ($ids !== null && !in_array((int)$employeeId, $ids, true)) {
        fail('ليست لديك صلاحية لهذا الإجراء', 403);
    }
}

// خانة "القسم" القديمة في بيانات الموظف بتفضل نفس اسم الإدارة (بتستخدمها شاشات العهد والفلاتر والطباعة)
function hr_sync_department_names()
{
    q('UPDATE employees SET department = (SELECT d.name FROM departments d WHERE d.id = employees.dept_id) WHERE dept_id IS NOT NULL');
}

// العهد اللي مع كل موظف: اللي معاه دلوقتي، والمرتجع اللي لسه مستني توقيع إقراره
function hr_custody_by_employee()
{
    $out = [];
    foreach (q_all("SELECT c.id AS custody_id, c.employee_id, c.out_handover_id, c.in_handover_id, c.return_status,
            i.id AS item_id, i.code, i.name, i.type, i.status, CASE WHEN " . pending_return_sql() . " THEN 1 ELSE 0 END AS pending_return
        FROM custody c JOIN items i ON i.id = c.item_id
        WHERE c.in_handover_id IS NULL OR " . pending_return_sql() . " ORDER BY c.id") as $r) {
        $r['pending_return'] = (int)$r['pending_return'];
        $out[(int)$r['employee_id']][] = $r;
    }
    return $out;
}

// صف الموظف لشاشات الـ HR. المرتب والتأمينات بس للي معاه صلاحية عرض المرتبات
function hr_employee_row(array $e, array $custody, array $rates)
{
    $row = [
        'id' => (int)$e['id'], 'code' => $e['code'], 'name' => $e['name'], 'title' => (string)$e['job_title'], 'dept_id' => $e['dept_id'] !== null ? (int)$e['dept_id'] : null,
        'is_manager' => (int)$e['is_manager'], 'hire_date' => $e['hire_date'], 'hr_status' => $e['hr_status'], 'active' => (int)$e['active'],
        'phone' => $e['phone'], 'national_id' => $e['national_id'], 'offboard' => (object)hr_json($e['hr_offboard']),
        'items' => $custody[(int)$e['id']] ?? [],
        'eval_pct' => hr_comp_maps()['eval'][(int)$e['id']] ?? null,
    ];
    if (can('hr_salary')) {
        $salary = (float)$e['salary'];
        $social = $e['social_ins'] !== null ? (float)$e['social_ins'] : round($salary * $rates['social'] / 100, 2);
        $health = $e['health_ins'] !== null ? (float)$e['health_ins'] : round($salary * $rates['health'] / 100, 2);
        $row += ['salary' => $salary, 'social' => $social, 'health' => $health, 'social_custom' => $e['social_ins'] !== null, 'health_custom' => $e['health_ins'] !== null,
            'social_ins' => $e['social_ins'] !== null ? (float)$e['social_ins'] : null, 'health_ins' => $e['health_ins'] !== null ? (float)$e['health_ins'] : null,
            'total' => round($salary + $social + $health, 2)];
        // الحوافز والبونس: البونس بنسبة التقييم، ولو لسه مااتقيّمش بيتحسب كامل (تقديري) لحد التقييم
        $maps = hr_comp_maps();
        $months = hr_bonus_months();
        $inc = $maps['month'][(int)$e['id']] ?? 0;
        $incYear = $maps['year'][(int)$e['id']] ?? 0;
        $bonusMax = round($salary * $months, 2);
        $pct = $row['eval_pct'];
        $bonus = $pct === null ? $bonusMax : round($bonusMax * $pct / 100, 2);
        $row += ['incentives_month' => $inc, 'incentives_year' => $incYear, 'bonus_max' => $bonusMax, 'bonus' => $bonus, 'bonus_estimated' => $pct === null,
            'bonus_monthly' => round($bonus / 12, 2)];
        $row['base_total'] = $row['total'];
        $row['total'] = round($row['total'] + $inc + $bonus / 12, 2);
        $row['annual_total'] = round(($salary + $social + $health) * 12 + $incYear + $bonus, 2);
    }
    return $row;
}

function hr_org()
{
    need('hr_view');
    $custody = hr_custody_by_employee();
    $rates = hr_rates();
    $contracts = hr_contracts_by_employee();
    $accounts = array_column(q_all('SELECT employee_id, username FROM users WHERE employee_id IS NOT NULL'), 'username', 'employee_id');
    $map = function ($e) use ($custody, $rates, $contracts, $accounts) {
        return hr_employee_row($e, $custody, $rates) + ['contract' => hr_contract_summary($contracts[(int)$e['id']] ?? []), 'username' => $accounts[$e['id']] ?? null];
    };
    $depts = q_all('SELECT * FROM departments ORDER BY sort, id');
    $emps = q_all('SELECT * FROM employees WHERE active = 1 ORDER BY is_manager DESC, name');
    $former = q_all('SELECT * FROM employees WHERE active = 0 ORDER BY id DESC LIMIT 500');
    // المدير: الإدارات اللي هو مديرها وما تحتها بس، وأعلاها بيبقى أعلى الشجرة عنده
    $scope = team_dept_ids();
    if ($scope !== null) {
        $depts = array_values(array_filter($depts, function ($d) use ($scope) { return in_array((int)$d['id'], $scope, true); }));
        foreach ($depts as &$d) {
            if (!in_array((int)$d['parent_id'], $scope, true)) {
                $d['parent_id'] = null;
            }
        }
        unset($d);
        $emps = array_values(array_filter($emps, function ($e) use ($scope) { return in_array((int)$e['dept_id'], $scope, true); }));
        $former = [];
    }
    return [
        'depts' => array_map(function ($d) {
            return ['id' => (int)$d['id'], 'name' => $d['name'], 'parent_id' => $d['parent_id'] !== null ? (int)$d['parent_id'] : null, 'color' => $d['color'] ?: null];
        }, $depts),
        'colors' => DEPT_COLORS,
        'scoped' => $scope !== null,
        // الوظائف اللي جاري التعيين عليها (في نطاق المدير بس لو مدير)
        'positions' => array_values(array_map(function ($p) {
            return ['id' => (int)$p['id'], 'dept_id' => (int)$p['dept_id'], 'title' => $p['title'], 'is_manager' => (int)$p['is_manager'], 'notes' => (string)$p['notes'], 'created_at' => $p['created_at']];
        }, array_filter(q_all('SELECT * FROM positions ORDER BY is_manager DESC, id'), function ($p) use ($scope) { return $scope === null || in_array((int)$p['dept_id'], $scope, true); }))),
        'employees' => array_map($map, $emps),
        // غير النشطين: اللي تركوا العمل أو اتوقفوا
        'former' => array_map($map, $former),
        'rates' => can('hr_salary') ? $rates : null,
        'bonus_months' => hr_bonus_months(), 'month' => substr(today(), 0, 7), 'year' => (int)substr(today(), 0, 4),
        'offboard' => HR_OFFBOARD, 'reasons' => hr_leave_reasons(), 'warn_days' => (int)cfg('hr_contract_warn_days'),
    ];
}

// ---------------------------------------------------------------- الهيكل
function hr_dept_save()
{
    need('hr_structure');
    $id = in_int('id');
    $name = trim(mb_substr((string)in('name', ''), 0, 100));
    if (mb_strlen($name) < 2) {
        fail('اكتب اسم الإدارة (حرفين على الأقل)');
    }
    $old = $id ? hr_dept($id) : null;
    if ($id && !$old) {
        fail('الإدارة غير موجودة، حدّث الصفحة', 404);
    }
    $parent = in_int('parent_id');
    if ($old && $old['parent_id'] === null) {
        $parent = null; // أعلى الشجرة مالهاش إدارة فوقها
    } else {
        if (!$parent || !hr_dept($parent)) {
            fail('اختر الإدارة التي ستتبعها');
        }
        if ($id && in_array($parent, hr_subtree($id), true)) {
            fail('لا يمكن أن تتبع الإدارة نفسها أو قسمًا تحتها');
        }
    }
    if ($id) {
        $upd = ['name' => $name, 'parent_id' => $parent];
        // لون الإدارة في الشجرة: من الألوان المتاحة، أو فاضي = تلقائي
        if (($c = in('color', '__keep')) !== '__keep') {
            $upd['color'] = in_array($c, DEPT_COLORS, true) ? $c : null;
        }
        update('departments', $id, $upd);
        $mgr = in('manager_id', '__keep');
        if ($mgr !== '__keep') {
            $mgr = (int)$mgr;
            if ($mgr && !q_val('SELECT id FROM employees WHERE id = ? AND dept_id = ? AND active = 1', [$mgr, $id])) {
                fail('يجب أن يكون مدير الإدارة من موظفيها');
            }
            q('UPDATE employees SET is_manager = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE dept_id = ?', [$mgr, $id]);
        }
        hr_sync_department_names();
        log_activity('تعديل إدارة', 'department', $id, $name . ($old['name'] !== $name ? ' (كانت: ' . $old['name'] . ')' : ''));
    } else {
        $id = insert('departments', ['name' => $name, 'parent_id' => $parent, 'sort' => (int)q_val('SELECT COALESCE(MAX(sort), 0) + 10 FROM departments'), 'created_at' => now()]);
        log_activity('إضافة إدارة', 'department', $id, $name . ' — تابعة لـ ' . q_val('SELECT name FROM departments WHERE id = ?', [$parent]));
    }
    return ['id' => $id];
}

function hr_dept_delete()
{
    need('hr_structure');
    $d = hr_dept(in_int('id'));
    if (!$d) {
        fail('الإدارة غير موجودة', 404);
    }
    if ($d['parent_id'] === null) {
        fail('لا يمكن حذف أعلى الشجرة');
    }
    if (q_val('SELECT COUNT(*) FROM departments WHERE parent_id = ?', [$d['id']])) {
        fail('هذه الإدارة تحتها أقسام. انقلها إلى إدارة أخرى أولًا');
    }
    if (q_val('SELECT COUNT(*) FROM employees WHERE dept_id = ? AND active = 1', [$d['id']])) {
        fail('هذه الإدارة بها موظفون. سكّنهم في إدارة أخرى أولًا');
    }
    if (q_val('SELECT COUNT(*) FROM positions WHERE dept_id = ?', [$d['id']])) {
        fail('هذه الإدارة بها وظائف جاري التعيين عليها. احذفها أو انقلها أولًا');
    }
    q('UPDATE employees SET dept_id = NULL WHERE dept_id = ?', [$d['id']]);
    q('DELETE FROM departments WHERE id = ?', [$d['id']]);
    log_activity('حذف إدارة', 'department', $d['id'], $d['name']);
    return ['ok' => true];
}

// ---------------------------------------------------------------- التسكين والمرتبات
function hr_place()
{
    need('hr_place');
    $e = hr_employee(in_int('employee_id'));
    if (!$e['active']) {
        fail('هذا الموظف موقوف أو ترك العمل');
    }
    $row = [];
    if (in('dept_id', '__keep') !== '__keep') {
        $dept = in_int('dept_id');
        if ($dept && !hr_dept($dept)) {
            fail('الإدارة غير موجودة، حدّث الصفحة');
        }
        $row['dept_id'] = $dept ?: null;
        if ((int)$e['dept_id'] !== (int)$dept) {
            $row['is_manager'] = 0;
        }
        if (!$dept) {
            $row['department'] = '';
        }
    }
    if (in('title', null) !== null) {
        $row['job_title'] = in_str('title');
    }
    if (in('is_manager', null) !== null) {
        $deptId = array_key_exists('dept_id', $row) ? $row['dept_id'] : $e['dept_id'];
        $on = in('is_manager') ? 1 : 0;
        if ($on && !$deptId) {
            fail('سكّن الموظف في إدارة أولًا قبل جعله مديرًا لها');
        }
        // الإدارة ممكن يبقى ليها أكتر من مدير
        $row['is_manager'] = $on;
    }
    // المرتب والتأمينات للي معاه صلاحية عرض المرتبات بس. خانة التأمين الفاضية = بالنسبة من المرتب
    foreach (['salary' => 'salary', 'social_ins' => 'social_ins', 'health_ins' => 'health_ins'] as $k => $col) {
        $v = in($k, '__keep');
        if ($v === '__keep') {
            continue;
        }
        need('hr_salary');
        if ($v === '' || $v === null) {
            $row[$col] = $k === 'salary' ? 0 : null;
        } elseif (!is_numeric($v) || $v < 0 || $v > 10000000) {
            fail('اكتب مبلغًا صحيحًا');
        } else {
            $row[$col] = round((float)$v, 2);
        }
    }
    if ($row) {
        update('employees', $e['id'], $row);
        hr_sync_department_names();
        $what = [];
        if (array_key_exists('dept_id', $row)) {
            $what[] = 'الإدارة: ' . ($row['dept_id'] ? q_val('SELECT name FROM departments WHERE id = ?', [$row['dept_id']]) : 'غير مسكّن');
        }
        if (isset($row['job_title'])) {
            $what[] = 'المسمى: ' . $row['job_title'];
        }
        if (isset($row['is_manager'])) {
            $what[] = $row['is_manager'] ? 'مدير الإدارة' : 'ليس مديرًا';
        }
        if (array_intersect_key($row, ['salary' => 1, 'social_ins' => 1, 'health_ins' => 1])) {
            $what[] = 'تعديل المرتب/التأمينات';
        }
        log_activity('تسكين موظف', 'employee', $e['id'], $e['name'] . ' — ' . implode('، ', $what));
    }
    return ['ok' => true];
}

// تعديل قائمة أسباب إنهاء الخدمة (القائمة اللي بتظهر في «إنهاء الخدمة وإخلاء الطرف»)
function hr_reasons_save()
{
    need('hr_leave');
    $list = [];
    foreach ((array)in('reasons', []) as $r) {
        $r = trim(mb_substr(preg_replace('/\s+/u', ' ', (string)$r), 0, 100));
        if ($r !== '' && !in_array($r, $list, true)) {
            $list[] = $r;
        }
    }
    if (!$list) {
        fail('اكتب سببًا واحدًا على الأقل');
    }
    if (count($list) > 30) {
        fail('أقصى عدد 30 سببًا');
    }
    $v = json_encode($list, JSON_UNESCAPED_UNICODE);
    if (q_val("SELECT COUNT(*) FROM meta WHERE k = 'hr_leave_reasons'")) {
        q("UPDATE meta SET v = ? WHERE k = 'hr_leave_reasons'", [$v]);
    } else {
        q("INSERT INTO meta (k, v) VALUES ('hr_leave_reasons', ?)", [$v]);
    }
    log_activity('تعديل أسباب إنهاء الخدمة', null, null, implode('، ', $list));
    return ['ok' => true, 'reasons' => $list];
}

function hr_rates_save()
{
    need('hr_settings');
    $r = [];
    foreach (['social', 'health'] as $k) {
        $v = in($k);
        if (!is_numeric($v) || $v < 0 || $v > 100) {
            fail('النسبة من 0 إلى 100');
        }
        $r[$k] = round((float)$v, 2);
    }
    $v = json_encode($r);
    if (!q("UPDATE meta SET v = ? WHERE k = 'hr_rates'", [$v])->rowCount()) {
        if (q_val("SELECT COUNT(*) FROM meta WHERE k = 'hr_rates'")) {
            return ['ok' => true];
        }
        q("INSERT INTO meta (k, v) VALUES ('hr_rates', ?)", [$v]);
    }
    log_activity('تعديل نسب التأمينات', null, null, 'اجتماعي ' . $r['social'] . '% — صحي ' . $r['health'] . '%');
    return ['ok' => true];
}

// ---------------------------------------------------------------- التعيين
function hr_hire()
{
    need('hr_hire');
    $name = in_str('name');
    if (mb_strlen($name) < 5) {
        fail('اكتب اسم الموظف بالكامل');
    }
    $nid = in_str('national_id', 32);
    if ($nid !== '' && !preg_match('/^\d{14}$/', $nid)) {
        fail('الرقم القومي 14 رقم');
    }
    // التعيين على وظيفة جاري التعيين عليها: الإدارة والمسمى منها، والوظيفة بتتشال بعد التعيين
    $pos = in_int('position_id') ? q_one('SELECT * FROM positions WHERE id = ?', [in_int('position_id')]) : null;
    if (in_int('position_id') && !$pos) {
        fail('هذه الوظيفة عُيّن عليها موظف بالفعل أو حُذفت، حدّث الصفحة');
    }
    $dept = hr_dept($pos ? (int)$pos['dept_id'] : in_int('dept_id'));
    if (!$dept) {
        fail('اختر الإدارة');
    }
    $title = $pos ? $pos['title'] : in_str('title');
    if ($title === '') {
        fail('اكتب المسمى الوظيفي');
    }
    $salary = null;
    if (in('salary', null) !== null && in('salary') !== '') {
        need('hr_salary');
        if (!is_numeric(in('salary')) || in('salary') <= 0) {
            fail('اكتب المرتب الشهري');
        }
        $salary = round((float)in('salary'), 2);
    }
    $hired = in_date('hire_date', today());
    if (in_str('code', 64) !== '' && q_val('SELECT id FROM employees WHERE code = ?', [in_str('code', 64)])) {
        fail('كود الموظف مستخدم لموظف آخر');
    }
    db()->beginTransaction();
    $id = insert('employees', [
        'code' => in_str('code', 64), 'name' => $name, 'national_id' => $nid, 'phone' => in_str('phone', 32), 'email' => in_str('email'),
        'dept_id' => (int)$dept['id'], 'department' => $dept['name'], 'job_title' => $title, 'salary' => $salary, 'hire_date' => $hired,
        'hr_status' => 'نشط', 'active' => 1, 'created_at' => now(), 'is_manager' => $pos ? (int)$pos['is_manager'] : 0,
    ]);
    if ($pos) {
        q('DELETE FROM positions WHERE id = ?', [$pos['id']]);
    }
    // حساب الدخول بيتعمل ويتربط بالموظف من «المستخدمين»
    log_activity('تعيين موظف', 'employee', $id, $name . ' — ' . $title . ' — ' . $dept['name']);
    // تسليم العهدة مش من هنا: بعد التعيين الموظف بيظهر في سيستم الأصول ويستلم من هناك
    db()->commit();
    return ['employee_id' => $id];
}

// ---------------------------------------------------------------- إنهاء الخدمة وإخلاء الطرف
function hr_leave_start()
{
    need('hr_leave');
    $e = hr_employee(in_int('employee_id'));
    if (!$e['active'] || $e['hr_status'] !== 'نشط') {
        fail('هذا الموظف ليس على رأس العمل أو بدأ إخلاء طرفه بالفعل');
    }
    $reason = in_str('reason', 64);
    if (!in_array($reason, hr_leave_reasons(), true)) {
        fail('اختر سبب إنهاء الخدمة');
    }
    $last = in_date('last_day', today());
    update('employees', $e['id'], ['hr_status' => 'إخلاء طرف', 'hr_offboard' => json_encode([
        'reason' => $reason, 'last_day' => $last, 'notes' => in_str('notes', 500), 'checks' => array_fill_keys(array_keys(HR_OFFBOARD), false),
        'started_at' => now(), 'started_by' => current_user()['name'], 'returned' => [],
    ], JSON_UNESCAPED_UNICODE)]);
    log_activity('بدء إخلاء طرف', 'employee', $e['id'], $e['name'] . ' — ' . $reason . ' — آخر يوم ' . $last);
    return ['ok' => true];
}

function hr_leave_cancel()
{
    need('hr_leave');
    $e = hr_employee(in_int('employee_id'));
    if ($e['hr_status'] !== 'إخلاء طرف') {
        fail('هذا الموظف ليس في إخلاء طرف');
    }
    update('employees', $e['id'], ['hr_status' => 'نشط', 'hr_offboard' => null]);
    log_activity('إلغاء إخلاء طرف', 'employee', $e['id'], $e['name']);
    return ['ok' => true];
}

function hr_offboard_check()
{
    need('hr_leave');
    $e = hr_employee(in_int('employee_id'));
    $key = in_str('key', 32);
    if ($e['hr_status'] !== 'إخلاء طرف' || !isset(HR_OFFBOARD[$key])) {
        fail('هذا الموظف ليس في إخلاء طرف، حدّث الصفحة');
    }
    $off = hr_json($e['hr_offboard']);
    $off['checks'][$key] = (bool)in('done');
    update('employees', $e['id'], ['hr_offboard' => json_encode($off, JSON_UNESCAPED_UNICODE)]);
    log_activity('بنود إخلاء الطرف', 'employee', $e['id'], $e['name'] . ' — ' . HR_OFFBOARD[$key] . ($off['checks'][$key] ? ' ✓' : ' (أُزيلت العلامة)'));
    return ['ok' => true];
}

// شهادة إخلاء الطرف: مابتطلعش غير لما مايبقاش مع الموظف أي عهدة (ولا مرتجع مستني توقيع) وكل البنود تتقفل
function hr_certify()
{
    need('hr_leave');
    $e = hr_employee(in_int('employee_id'));
    if ($e['hr_status'] !== 'إخلاء طرف') {
        fail('هذا الموظف ليس في إخلاء طرف');
    }
    $off = hr_json($e['hr_offboard']);
    foreach (HR_OFFBOARD as $k => $label) {
        if (empty($off['checks'][$k])) {
            fail('لم يُغلق هذا البند بعد: ' . $label);
        }
    }
    $left = hr_custody_by_employee()[(int)$e['id']] ?? [];
    if ($left) {
        fail('ما زال مع الموظف ' . count($left) . ' عهدة (أو مرتجع بانتظار رفع إقراره الموقّع)');
    }
    $returned = array_column(q_all('SELECT i.code FROM custody c JOIN items i ON i.id = c.item_id WHERE c.employee_id = ? AND c.returned_at >= ? ORDER BY c.id',
        [$e['id'], substr((string)($off['started_at'] ?? ''), 0, 10)]), 'code');
    $year = date('Y');
    $n = (int)q_val("SELECT COUNT(*) FROM employees WHERE hr_offboard LIKE ?", ['%"cert_no":"EKH-' . $year . '-%']) + 1;
    $off += ['returned' => []];
    $off['returned'] = $returned;
    $off['cert_no'] = 'EKH-' . $year . '-' . str_pad((string)$n, 4, '0', STR_PAD_LEFT);
    $off['left_at'] = now();
    $off['certified_by'] = current_user()['name'];
    db()->beginTransaction();
    update('employees', $e['id'], ['hr_status' => 'ترك العمل', 'active' => 0, 'is_manager' => 0, 'hr_offboard' => json_encode($off, JSON_UNESCAPED_UNICODE)]);
    // مكانه في الهيكل بيبقى وظيفة جاري التعيين عليها (لو اختار كده)
    if (in('vacate', 1) && $e['dept_id']) {
        insert('positions', ['dept_id' => (int)$e['dept_id'], 'title' => (string)$e['job_title'] ?: 'بدون مسمى', 'is_manager' => (int)$e['is_manager'],
            'notes' => 'بدلًا من ' . $e['name'], 'created_by' => current_user()['id'], 'created_at' => now()]);
    }
    // حساب "عهدتي" بتاعه بيتقفل
    q('UPDATE users SET active = 0 WHERE employee_id = ?', [$e['id']]);
    log_activity('شهادة إخلاء طرف', 'employee', $e['id'], $e['name'] . ' — ' . $off['cert_no']);
    db()->commit();
    return ['cert_no' => $off['cert_no']];
}

// ---------------------------------------------------------------- بروفايل الموظف: الحساب، العقود، الأوراق
const HR_DOC_KINDS = ['صورة البطاقة (الرقم القومي)', 'المؤهل الدراسي', 'الفيش الجنائي', 'شهادة الميلاد', 'صورة شخصية', 'موقف التجنيد', 'شهادة خبرة', 'كشف طبي', 'أخرى'];
const HR_REQUIRED_DOCS = ['صورة البطاقة (الرقم القومي)', 'المؤهل الدراسي', 'الفيش الجنائي', 'شهادة الميلاد', 'صورة شخصية'];

// مدة الخدمة من تاريخ التعيين
function hr_tenure($from, $to = null)
{
    if (!$from) {
        return null;
    }
    $a = new DateTime($from);
    $b = new DateTime($to ?: today());
    if ($b < $a) {
        return ['years' => 0, 'months' => 0, 'days' => 0];
    }
    $d = $a->diff($b);
    return ['years' => $d->y, 'months' => $d->m, 'days' => $d->days];
}

// حالة العقد الحالي: none (لا يوجد عقد) / open (غير محدد المدة) / ok / soon (قرب يخلص) / expired
function hr_contract_summary(array $contracts)
{
    if (!$contracts) {
        return ['state' => 'none', 'count' => 0, 'renewals' => 0, 'start_date' => null, 'end_date' => null, 'days_left' => null, 'first_start' => null];
    }
    usort($contracts, function ($x, $y) { return strcmp($x['start_date'], $y['start_date']) ?: $x['id'] - $y['id']; });
    $cur = end($contracts);
    $out = ['count' => count($contracts), 'renewals' => count($contracts) - 1, 'start_date' => $cur['start_date'], 'end_date' => $cur['end_date'], 'days_left' => null,
        'first_start' => $contracts[0]['start_date'], 'current_id' => (int)$cur['id']];
    if (!$cur['end_date']) {
        return $out + ['state' => 'open'];
    }
    $left = (int)floor((strtotime($cur['end_date']) - strtotime(today())) / 86400);
    $out['days_left'] = $left;
    $out['state'] = $left < 0 ? 'expired' : ($left <= (int)cfg('hr_contract_warn_days') ? 'soon' : 'ok');
    return $out;
}

function hr_contracts_by_employee()
{
    $out = [];
    foreach (q_all('SELECT id, employee_id, start_date, end_date FROM employee_contracts') as $c) {
        $out[(int)$c['employee_id']][] = $c;
    }
    return $out;
}

// حفظ ملف مرفوع (عقد أو مستند): PDF أو صورة، في فولدر المرفقات خارج مسار الموقع
function hr_store_file($empId)
{
    $f = $_FILES['file'] ?? null;
    if (!$f || ($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        fail('اختر الملف (PDF أو صورة)');
    }
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
        fail('لم يُرفع الملف كاملًا، حاول مرة أخرى');
    }
    $max = (int)cfg('scan_max_file_mb') * 1048576;
    if ($f['size'] <= 0 || $f['size'] > $max) {
        fail('يجب أن يكون حجم الملف أقل من ' . cfg('scan_max_file_mb') . ' ميجا');
    }
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    $ext = ['application/pdf' => 'pdf', 'image/jpeg' => 'jpg', 'image/png' => 'png'][$mime] ?? null;
    if (!$ext) {
        fail('يجب أن يكون الملف PDF أو صورة JPG / PNG');
    }
    $rel = 'hr/' . (int)$empId;
    $dir = attachments_dir() . '/' . $rel;
    if (!is_dir($dir) && !@mkdir($dir, 0750, true)) {
        fail('تعذر إنشاء مجلد ملفات الموظفين على الخادم', 500);
    }
    $name = bin2hex(random_bytes(12)) . '.' . $ext;
    if (!move_uploaded_file($f['tmp_name'], "$dir/$name")) {
        fail('تعذر حفظ الملف على الخادم', 500);
    }
    $orig = trim(mb_substr(basename((string)$f['name']), 0, 150)) ?: ('file.' . $ext);
    return ['file' => "$rel/$name", 'file_name' => $orig, 'mime' => $mime, 'size' => (int)$f['size']];
}

function hr_file_meta(array $r)
{
    return ['id' => (int)$r['id'], 'file_name' => $r['file_name'], 'mime' => $r['mime'], 'size' => (int)$r['size'], 'has_file' => (bool)$r['file'],
        'uploaded_at' => $r['uploaded_at'], 'uploaded_by_name' => $r['uploaded_by_name'] ?? null];
}

function hr_profile()
{
    need('hr_view');
    $e = hr_employee(in_int('id'));
    need_team_employee($e['id']);
    $row = hr_employee_row($e, hr_custody_by_employee(), hr_rates());
    $contracts = q_all('SELECT c.*, u.name AS uploaded_by_name FROM employee_contracts c LEFT JOIN users u ON u.id = c.uploaded_by WHERE c.employee_id = ? ORDER BY c.start_date, c.id', [$e['id']]);
    $row['contract'] = hr_contract_summary($contracts);
    $row['tenure'] = hr_tenure($e['hire_date'] ?: ($row['contract']['first_start'] ?? null), $e['hr_status'] === 'ترك العمل' ? substr((string)(hr_json($e['hr_offboard'])['left_at'] ?? ''), 0, 10) : null);
    $acc = q_one('SELECT id, username, name, active FROM users WHERE employee_id = ?', [$e['id']]);
    $row['account'] = $acc ? ['id' => (int)$acc['id'], 'username' => $acc['username'], 'name' => $acc['name'], 'active' => (int)$acc['active']] : null;
    $row['email'] = $e['email'];
    if (can('hr_docs')) {
        $row['contracts'] = array_map(function ($c) {
            return hr_file_meta($c) + ['kind' => $c['kind'], 'start_date' => $c['start_date'], 'end_date' => $c['end_date'], 'notes' => $c['notes']];
        }, $contracts);
        $row['docs'] = array_map(function ($d) {
            return hr_file_meta($d) + ['kind' => $d['kind'], 'title' => $d['title'], 'expires_on' => $d['expires_on'], 'notes' => $d['notes']];
        }, q_all('SELECT d.*, u.name AS uploaded_by_name FROM employee_docs d LEFT JOIN users u ON u.id = d.uploaded_by WHERE d.employee_id = ? ORDER BY d.id DESC', [$e['id']]));
    }
    // تاريخ العهدة كله: استلم إيه وإمتى، ورجّعه ولا لسه (علشان إخلاء الطرف)
    $row['custody_history'] = q_all("SELECT c.id, c.item_id, c.assigned_at, c.returned_at, c.out_handover_id, c.in_handover_id, c.return_status,
            i.code, i.name, i.type, i.status, ho.doc_no AS out_doc_no, ho.paper_signed_on AS out_signed_on, hi.doc_no AS in_doc_no, hi.paper_signed_on AS in_signed_on,
            CASE WHEN " . pending_return_sql() . " THEN 1 ELSE 0 END AS pending_return
        FROM custody c JOIN items i ON i.id = c.item_id JOIN handovers ho ON ho.id = c.out_handover_id LEFT JOIN handovers hi ON hi.id = c.in_handover_id
        WHERE c.employee_id = ? ORDER BY c.assigned_at DESC, c.id DESC", [$e['id']]);
    $row['evaluations'] = q_all('SELECT v.year, v.pct, v.notes, v.rated_at, u.name AS rated_by_name FROM employee_evaluations v LEFT JOIN users u ON u.id = v.rated_by WHERE v.employee_id = ? ORDER BY v.year DESC', [$e['id']]);
    if (can('hr_salary')) {
        $months = hr_bonus_months();
        foreach ($row['evaluations'] as &$v) {
            $v['bonus'] = round((float)$e['salary'] * $months * (float)$v['pct'] / 100, 2);
        }
        unset($v);
        $row['incentives'] = q_all('SELECT i.id, i.month, i.amount, i.reason, i.created_at, u.name AS created_by_name FROM employee_incentives i LEFT JOIN users u ON u.id = i.created_by
            WHERE i.employee_id = ? ORDER BY i.month DESC, i.id DESC LIMIT 60', [$e['id']]);
    }
    $row['log'] = q_all("SELECT l.created_at, l.action, l.details, u.name AS user_name FROM activity_log l LEFT JOIN users u ON u.id = l.user_id
        WHERE l.entity = 'employee' AND l.entity_id = ? ORDER BY l.id DESC LIMIT 40", [$e['id']]);
    return ['employee' => $row, 'doc_kinds' => HR_DOC_KINDS, 'required_docs' => HR_REQUIRED_DOCS, 'warn_days' => (int)cfg('hr_contract_warn_days')];
}

// المستخدمين اللي لسه مش مربوطين بموظف (علشان تسند بيانات الموظف لحسابه)
function hr_user_options()
{
    if (!can('hr_place') && !can('hr_hire')) {
        need('hr_place');
    }
    return q_all('SELECT id, username, name, role FROM users WHERE active = 1 AND employee_id IS NULL ORDER BY name');
}

function hr_link_user()
{
    need('hr_place');
    $e = hr_employee(in_int('employee_id'));
    $uid = in_int('user_id');
    $old = q_one('SELECT id, username FROM users WHERE employee_id = ?', [$e['id']]);
    if ($uid) {
        $u = q_one('SELECT id, username, employee_id FROM users WHERE id = ?', [$uid]);
        if (!$u) {
            fail('المستخدم غير موجود');
        }
        if ($u['employee_id'] && (int)$u['employee_id'] !== (int)$e['id']) {
            fail('هذا الحساب مرتبط بموظف آخر');
        }
    }
    if ($old && (int)$old['id'] !== $uid) {
        q('UPDATE users SET employee_id = NULL WHERE id = ?', [$old['id']]);
    }
    if ($uid) {
        q('UPDATE users SET employee_id = ? WHERE id = ?', [$e['id'], $uid]);
    }
    log_activity($uid ? 'ربط حساب مستخدم بموظف' : 'فك ربط حساب الموظف', 'employee', $e['id'], $e['name'] . ' — ' . ($uid ? q_val('SELECT username FROM users WHERE id = ?', [$uid]) : ($old['username'] ?? '')));
    return ['ok' => true];
}

function hr_contract_save()
{
    need('hr_docs');
    $e = hr_employee(in_int('employee_id'));
    $start = in_date('start_date');
    if (!$start) {
        fail('حدد تاريخ بداية العقد');
    }
    $end = in_date('end_date');
    if ($end && $end < $start) {
        fail('تاريخ نهاية العقد قبل بدايته');
    }
    $count = (int)q_val('SELECT COUNT(*) FROM employee_contracts WHERE employee_id = ?', [$e['id']]);
    $file = hr_store_file($e['id']);
    $id = insert('employee_contracts', $file + [
        'employee_id' => $e['id'], 'kind' => $count ? 'تجديد' : 'عقد أول', 'start_date' => $start, 'end_date' => $end ?: null, 'notes' => in_str('notes', 1000),
        'uploaded_by' => current_user()['id'], 'uploaded_at' => now(),
    ]);
    // أول عقد بيحدد تاريخ التعيين لو مش متسجل
    $set = [];
    if (!$e['hire_date']) {
        $set['hire_date'] = $start;
    }
    if ($set) {
        update('employees', $e['id'], $set);
    }
    log_activity($count ? 'تجديد عقد' : 'رفع عقد العمل', 'employee', $e['id'], $e['name'] . ' — من ' . $start . ($end ? ' حتى ' . $end : ' (غير محدد المدة)') . ($count ? ' — التجديد رقم ' . $count : ''));
    return ['id' => $id];
}

function hr_contract_delete()
{
    need('hr_docs');
    $c = q_one('SELECT * FROM employee_contracts WHERE id = ?', [in_int('id')]);
    if (!$c) {
        fail('العقد غير موجود', 404);
    }
    if ((int)q_val('SELECT id FROM employee_contracts WHERE employee_id = ? ORDER BY start_date DESC, id DESC LIMIT 1', [$c['employee_id']]) !== (int)$c['id']) {
        fail('يمكنك حذف آخر عقد فقط (إذا رُفع بالخطأ)');
    }
    q('DELETE FROM employee_contracts WHERE id = ?', [$c['id']]);
    if ($c['file']) {
        @unlink(attachments_dir() . '/' . $c['file']);
    }
    log_activity('حذف عقد', 'employee', $c['employee_id'], q_val('SELECT name FROM employees WHERE id = ?', [$c['employee_id']]) . ' — من ' . $c['start_date']);
    return ['ok' => true];
}

function hr_doc_upload()
{
    need('hr_docs');
    $e = hr_employee(in_int('employee_id'));
    $kind = in_str('kind', 64);
    if (!in_array($kind, HR_DOC_KINDS, true)) {
        fail('اختر نوع المستند');
    }
    $exp = in_date('expires_on');
    $file = hr_store_file($e['id']);
    $id = insert('employee_docs', $file + [
        'employee_id' => $e['id'], 'kind' => $kind, 'title' => in_str('title'), 'expires_on' => $exp ?: null, 'notes' => in_str('notes', 1000),
        'uploaded_by' => current_user()['id'], 'uploaded_at' => now(),
    ]);
    log_activity('رفع مستند للموظف', 'employee', $e['id'], $e['name'] . ' — ' . $kind . (in_str('title') !== '' ? ': ' . in_str('title') : ''));
    return ['id' => $id];
}

function hr_doc_delete()
{
    need('hr_docs');
    $d = q_one('SELECT * FROM employee_docs WHERE id = ?', [in_int('id')]);
    if (!$d) {
        fail('المستند غير موجود', 404);
    }
    q('DELETE FROM employee_docs WHERE id = ?', [$d['id']]);
    if ($d['file']) {
        @unlink(attachments_dir() . '/' . $d['file']);
    }
    log_activity('حذف مستند للموظف', 'employee', $d['employee_id'], q_val('SELECT name FROM employees WHERE id = ?', [$d['employee_id']]) . ' — ' . $d['kind']);
    return ['ok' => true];
}

// عرض أو تنزيل ملف عقد أو مستند (للي معاه صلاحية العقود والأوراق بس)
function hr_send_file()
{
    need('hr_docs');
    $table = in_str('kind', 16) === 'contract' ? 'employee_contracts' : 'employee_docs';
    $r = q_one("SELECT * FROM $table WHERE id = ?", [in_int('id')]);
    $path = $r && $r['file'] ? attachments_dir() . '/' . $r['file'] : null;
    if (!$path || !is_file($path)) {
        fail('الملف غير موجود على الخادم', 404);
    }
    session_write_close();
    $name = $r['file_name'] ?: basename($path);
    header('Content-Type: ' . $r['mime']);
    header('Content-Length: ' . filesize($path));
    header('Content-Disposition: ' . (in('download') ? 'attachment' : 'inline') . '; filename="' . preg_replace('/[^A-Za-z0-9._-]+/', '-', $name) . '"; filename*=UTF-8\'\'' . rawurlencode($name));
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    readfile($path);
    exit;
}


// ---------------------------------------------------------------- التقييم والبونس والحوافز
// المدير المباشر لكل موظف: مدير إدارته، ولو هو نفسه المدير فمدير الإدارة اللي فوقها (نفس الشجرة)
// كل المديرين المباشرين لكل موظف (الإدارة ممكن يبقى ليها أكتر من مدير): موظف => [ids]
function hr_manager_sets()
{
    $depts = array_column(q_all('SELECT id, parent_id FROM departments'), 'parent_id', 'id');
    $mgr = [];
    foreach (q_all('SELECT id, dept_id FROM employees WHERE active = 1 AND is_manager = 1 AND dept_id IS NOT NULL ORDER BY id') as $m) {
        $mgr[(int)$m['dept_id']][] = (int)$m['id'];
    }
    $out = [];
    foreach (q_all('SELECT id, dept_id, is_manager FROM employees WHERE active = 1 AND dept_id IS NOT NULL') as $e) {
        $d = (int)$e['dept_id'];
        // مدير الإدارة: مديره المباشر هو مدير الإدارة اللي فوقها (مش زميله المدير في نفس الإدارة)
        if ((int)$e['is_manager']) {
            $d = (int)($depts[$d] ?? 0);
        }
        while ($d) {
            $found = array_values(array_diff($mgr[$d] ?? [], [(int)$e['id']]));
            if ($found) {
                $out[(int)$e['id']] = $found;
                break;
            }
            $d = (int)($depts[$d] ?? 0);
        }
    }
    return $out;
}

// المدير المباشر للعرض (أول مدير لو أكتر من واحد)
function hr_direct_managers()
{
    return array_map(function ($ids) { return $ids[0]; }, hr_manager_sets());
}

// الموظفين اللي المستخدم الحالي يقدر يقيّمهم: الكل (حوافز وبونس)، أو فريقه المباشر (تقييم فريقي)
function hr_rateable_ids()
{
    if (can('hr_incentives') || can('hr_rate_all')) {
        return null; // الكل
    }
    need('hr_rate');
    $me = (int)(current_user()['employee_id'] ?? 0);
    if (!$me) {
        return [];
    }
    return array_keys(array_filter(hr_manager_sets(), function ($ids) use ($me) { return in_array($me, $ids, true); }));
}

function hr_rate_list()
{
    if (!can('hr_incentives') && !can('hr_rate_all')) {
        need('hr_rate');
    }
    $year = in_int('year') ?: (int)substr(today(), 0, 4);
    $ids = hr_rateable_ids();
    $evals = [];
    foreach (q_all('SELECT v.*, u.name AS rated_by_name FROM employee_evaluations v LEFT JOIN users u ON u.id = v.rated_by WHERE v.year = ?', [$year]) as $v) {
        $evals[(int)$v['employee_id']] = $v;
    }
    $mgrs = hr_direct_managers();
    $names = array_column(q_all('SELECT id, name FROM employees'), 'name', 'id');
    $depts = array_column(q_all('SELECT id, name FROM departments'), 'name', 'id');
    $months = hr_bonus_months();
    $rows = [];
    foreach (q_all("SELECT * FROM employees WHERE active = 1 AND dept_id IS NOT NULL AND hr_status <> 'ترك العمل' ORDER BY name") as $e) {
        if ($ids !== null && !in_array((int)$e['id'], $ids, true)) {
            continue;
        }
        $v = $evals[(int)$e['id']] ?? null;
        $row = ['id' => (int)$e['id'], 'name' => $e['name'], 'title' => $e['job_title'], 'dept' => $depts[$e['dept_id']] ?? '', 'manager' => isset($mgrs[(int)$e['id']]) ? ($names[$mgrs[(int)$e['id']]] ?? '') : '',
            'pct' => $v ? (float)$v['pct'] : null, 'notes' => $v['notes'] ?? '', 'rated_by_name' => $v['rated_by_name'] ?? null, 'rated_at' => $v['rated_at'] ?? null];
        if (can('hr_salary')) {
            $row['salary'] = (float)$e['salary'];
            $row['bonus_max'] = round((float)$e['salary'] * $months, 2);
            $row['bonus'] = $v ? round($row['bonus_max'] * (float)$v['pct'] / 100, 2) : null;
        }
        $rows[] = $row;
    }
    $me = current_user();
    return ['year' => $year, 'bonus_months' => $months, 'rows' => $rows, 'scope' => $ids === null ? 'all' : 'team',
        'manager_name' => $ids !== null && $me['employee_id'] ? q_val('SELECT name FROM employees WHERE id = ?', [$me['employee_id']]) : null, 'linked' => (bool)$me['employee_id']];
}

function hr_rate_save()
{
    if (!can('hr_incentives') && !can('hr_rate_all')) {
        need('hr_rate');
    }
    $e = hr_employee(in_int('employee_id'));
    $ids = hr_rateable_ids();
    if ($ids !== null && !in_array((int)$e['id'], $ids, true)) {
        fail('هذا الموظف ليس من فريقك المباشر، ولا يمكنك تقييمه');
    }
    $year = in_int('year') ?: (int)substr(today(), 0, 4);
    if ($year < 2000 || $year > (int)substr(today(), 0, 4) + 1) {
        fail('السنة غير صحيحة');
    }
    $raw = in('pct', '');
    if ($raw === '' || $raw === null) {
        q('DELETE FROM employee_evaluations WHERE employee_id = ? AND year = ?', [$e['id'], $year]);
        log_activity('حذف تقييم', 'employee', $e['id'], $e['name'] . ' — ' . $year);
        return ['ok' => true];
    }
    if (!is_numeric($raw) || $raw < 0 || $raw > 100) {
        fail('التقييم نسبة من 0 إلى 100');
    }
    $pct = round((float)$raw, 2);
    $row = ['pct' => $pct, 'notes' => in_str('notes', 1000), 'rated_by' => current_user()['id'], 'rated_at' => now()];
    $old = q_one('SELECT id, pct FROM employee_evaluations WHERE employee_id = ? AND year = ?', [$e['id'], $year]);
    if ($old) {
        update('employee_evaluations', $old['id'], $row);
    } else {
        insert('employee_evaluations', $row + ['employee_id' => $e['id'], 'year' => $year]);
    }
    log_activity('تقييم موظف', 'employee', $e['id'], $e['name'] . ' — ' . $year . ': ' . $pct . '%' . ($old ? ' (كان ' . (float)$old['pct'] . '%)' : ''));
    return ['ok' => true];
}

function hr_incentives_list()
{
    need('hr_incentives');
    $month = preg_match('/^\d{4}-\d{2}$/', in_str('month', 7)) ? in_str('month', 7) : substr(today(), 0, 7);
    return [
        'month' => $month,
        'items' => q_all('SELECT i.id, i.employee_id, i.month, i.amount, i.reason, i.created_at, e.name AS employee_name, e.job_title AS title, d.name AS dept, u.name AS created_by_name
            FROM employee_incentives i JOIN employees e ON e.id = i.employee_id LEFT JOIN departments d ON d.id = e.dept_id LEFT JOIN users u ON u.id = i.created_by
            WHERE i.month = ? ORDER BY i.id DESC', [$month]),
        'employees' => q_all("SELECT e.id, e.name, e.job_title AS title, d.name AS dept FROM employees e LEFT JOIN departments d ON d.id = e.dept_id
            WHERE e.active = 1 AND e.dept_id IS NOT NULL ORDER BY e.name"),
    ];
}

function hr_incentive_add()
{
    need('hr_incentives');
    $e = hr_employee(in_int('employee_id'));
    if (!$e['active']) {
        fail('هذا الموظف موقوف أو ترك العمل');
    }
    $month = in_str('month', 7);
    if (!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) {
        fail('اختر الشهر');
    }
    $amount = in('amount');
    if (!is_numeric($amount) || $amount <= 0 || $amount > 10000000) {
        fail('اكتب مبلغ الحافز');
    }
    $reason = in_str('reason');
    if ($reason === '') {
        fail('اكتب سبب الحافز');
    }
    $id = insert('employee_incentives', ['employee_id' => $e['id'], 'month' => $month, 'amount' => round((float)$amount, 2), 'reason' => $reason, 'created_by' => current_user()['id'], 'created_at' => now()]);
    log_activity('حافز شهري', 'employee', $e['id'], $e['name'] . ' — ' . $month . ' — ' . round((float)$amount, 2) . ' ج.م — ' . $reason);
    return ['id' => $id];
}

function hr_incentive_delete()
{
    need('hr_incentives');
    $i = q_one('SELECT * FROM employee_incentives WHERE id = ?', [in_int('id')]);
    if (!$i) {
        fail('الحافز غير موجود', 404);
    }
    q('DELETE FROM employee_incentives WHERE id = ?', [$i['id']]);
    log_activity('حذف حافز', 'employee', $i['employee_id'], q_val('SELECT name FROM employees WHERE id = ?', [$i['employee_id']]) . ' — ' . $i['month'] . ' — ' . (float)$i['amount'] . ' ج.م');
    return ['ok' => true];
}

function hr_bonus_save()
{
    need('hr_settings');
    $m = in('months');
    if (!is_numeric($m) || $m < 0 || $m > 24) {
        fail('عدد شهور البونس من 0 إلى 24');
    }
    $v = json_encode(['months' => round((float)$m, 2)]);
    if (!q("UPDATE meta SET v = ? WHERE k = 'hr_bonus'", [$v])->rowCount() && !q_val("SELECT COUNT(*) FROM meta WHERE k = 'hr_bonus'")) {
        q("INSERT INTO meta (k, v) VALUES ('hr_bonus', ?)", [$v]);
    }
    log_activity('تعديل البونس السنوي', null, null, round((float)$m, 2) . ' شهر من المرتب × نسبة التقييم');
    return ['ok' => true];
}


// تصدير موظفين إدارة (وأقسامها) بنفس فلتر الشاشة: active / inactive / all
function hr_export_csv()
{
    need('hr_export');
    $org = hr_org();
    $dept = in_int('dept') ?: (int)array_values(array_filter($org['depts'], function ($d) { return $d['parent_id'] === null; }))[0]['id'];
    $ids = hr_subtree($dept);
    $status = in_str('status', 16) ?: 'active';
    $list = $status === 'inactive' ? $org['former'] : ($status === 'all' ? array_merge($org['employees'], $org['former']) : $org['employees']);
    $list = array_values(array_filter($list, function ($e) use ($ids) { return in_array($e['dept_id'], $ids, true); }));
    $deptNames = array_column($org['depts'], 'name', 'id');
    $mgrs = hr_direct_managers();
    $names = array_column(q_all('SELECT id, name FROM employees'), 'name', 'id');
    $state = ['none' => 'لا يوجد عقد', 'open' => 'غير محدد المدة', 'ok' => 'ساري', 'soon' => 'قارب على الانتهاء', 'expired' => 'منتهٍ'];
    $money = can('hr_salary');
    $rows = array_map(function ($e) use ($deptNames, $mgrs, $names, $state, $money) {
        $c = $e['contract'];
        $row = [$e['code'], $e['name'], $deptNames[$e['dept_id']] ?? '', $e['title'], $e['is_manager'] ? 'نعم' : '', isset($mgrs[$e['id']]) ? ($names[$mgrs[$e['id']]] ?? '') : '',
            $e['hire_date'], $state[$c['state']] ?? '', $c['end_date'], $c['count'] ? $c['renewals'] : '', $e['hr_status'], $e['username'] ?? '', $e['eval_pct'],
            implode('، ', array_map(function ($i) { return $i['code'] . ' (' . $i['status'] . ')'; }, $e['items'])), $e['phone'], $e['national_id']];
        if ($money) {
            $row = array_merge($row, [$e['salary'], $e['social'], $e['health'], $e['incentives_month'], $e['bonus'], $e['total']]);
        }
        return $row;
    }, $list);
    $heads = ['الكود', 'الموظف', 'الإدارة', 'المسمى الوظيفي', 'مدير الإدارة', 'المدير المباشر', 'تاريخ التعيين', 'حالة العقد', 'نهاية العقد', 'مرات التجديد', 'الحالة', 'حساب الدخول',
        'تقييم السنة %', 'العهدة', 'الموبايل', 'الرقم القومي'];
    if ($money) {
        $heads = array_merge($heads, ['المرتب', 'تأمين اجتماعي', 'تأمين صحي', 'حوافز الشهر', 'البونس السنوي', 'التكلفة الشهرية']);
    }
    log_activity('تصدير موظفين Excel', null, null, ($deptNames[$dept] ?? '') . ' — ' . count($rows) . ' موظف');
    csv_out('employees-hr-' . today() . '.csv', $heads, $rows);
}

// ---------------------------------------------------------------- الوظائف اللي جاري التعيين عليها
// إضافة وظيفة في الهيكل لسه مالهاش موظف (منفصلة عن تعيين موظف). count = عدد الوظائف بنفس المسمى
function hr_position_save()
{
    need('hr_hire');
    $id = in_int('id');
    $dept = hr_dept(in_int('dept_id'));
    if (!$dept) {
        fail('اختر الإدارة');
    }
    $title = in_str('title');
    if ($title === '') {
        fail('اكتب المسمى الوظيفي');
    }
    $row = ['dept_id' => (int)$dept['id'], 'title' => $title, 'is_manager' => in('is_manager') ? 1 : 0, 'notes' => in_str('notes', 500)];
    if ($id) {
        if (!q_val('SELECT id FROM positions WHERE id = ?', [$id])) {
            fail('الوظيفة غير موجودة، حدّث الصفحة', 404);
        }
        update('positions', $id, $row);
        log_activity('تعديل وظيفة جاري التعيين', 'department', $dept['id'], $title . ' — ' . $dept['name']);
        return ['id' => $id];
    }
    $count = max(1, min(50, (int)in('count', 1)));
    if ($row['is_manager']) {
        $count = 1;
    }
    for ($i = 0; $i < $count; $i++) {
        $id = insert('positions', $row + ['created_by' => current_user()['id'], 'created_at' => now()]);
    }
    log_activity('إضافة وظيفة جاري التعيين', 'department', $dept['id'], $title . ($count > 1 ? ' × ' . $count : '') . ($row['is_manager'] ? ' (مدير الإدارة)' : '') . ' — ' . $dept['name']);
    return ['id' => $id, 'count' => $count];
}

function hr_position_delete()
{
    need('hr_hire');
    $p = q_one('SELECT * FROM positions WHERE id = ?', [in_int('id')]);
    if (!$p) {
        fail('الوظيفة غير موجودة، حدّث الصفحة', 404);
    }
    q('DELETE FROM positions WHERE id = ?', [$p['id']]);
    log_activity('حذف وظيفة جاري التعيين', 'department', $p['dept_id'], $p['title']);
    return ['ok' => true];
}
