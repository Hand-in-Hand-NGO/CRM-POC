<?php
/*
 * سيستم الـ HR: الهيكل التنظيمي (شجرة الإدارات)، وتسكين الموظفين ومرتباتهم وتأميناتهم،
 * والتعيين وإخلاء الطرف. مربوط بنفس جدول الموظفين، وبالعهد (التسليم والمرتجع بنفس مسار جاري التوقيع).
 */

const HR_STATUSES = ['نشط', 'تحت التعيين', 'إخلاء طرف', 'ترك العمل'];
const HR_ONBOARD = [
    'contract' => 'توقيع عقد العمل',
    'docs' => 'استلام المستندات (البطاقة، المؤهل، الفيش)',
    'insurance' => 'التسجيل في التأمينات',
    'account' => 'إنشاء حساب «عهدتي» على نظام العهد',
];
const HR_OFFBOARD = [
    'account' => 'قفل حساب «عهدتي» وحسابات الشغل (الإيميل، السيستم)',
    'handover' => 'تسليم الشغل والملفات للمدير المباشر',
    'settlement' => 'التسوية المالية: آخر مرتب ورصيد الإجازات',
];
const HR_LEAVE_REASONS = ['استقالة', 'انتهاء العقد', 'إنهاء تعاقد من الجمعية', 'أخرى'];

// نسب التأمين الاجتماعي والصحي من المرتب (بتتظبط من إعدادات الـ HR)
function hr_rates()
{
    $r = json_decode((string)q_val("SELECT v FROM meta WHERE k = 'hr_rates'"), true) ?: [];
    return ['social' => (float)($r['social'] ?? 18.75), 'health' => (float)($r['health'] ?? 4)];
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

// الموظف "تحت التعيين" بيبقى "نشط" لما بنود التعيين تخلص وإقرارات استلام عهده تترفع
function hr_refresh_onboarding()
{
    foreach (q_all("SELECT id, hr_onboard FROM employees WHERE hr_status = 'تحت التعيين'") as $e) {
        $done = hr_json($e['hr_onboard']);
        if (array_filter(array_keys(HR_ONBOARD), function ($k) use ($done) { return empty($done[$k]); })) {
            continue;
        }
        $pending = q_val('SELECT COUNT(*) FROM custody c JOIN items i ON i.id = c.item_id WHERE c.employee_id = ? AND c.in_handover_id IS NULL AND i.status = ?', [$e['id'], ST_SIGN]);
        if (!$pending) {
            update('employees', $e['id'], ['hr_status' => 'نشط']);
            log_activity('اكتمال إجراءات التعيين', 'employee', $e['id'], q_val('SELECT name FROM employees WHERE id = ?', [$e['id']]));
        }
    }
}

// صف الموظف لشاشات الـ HR. المرتب والتأمينات بس للي معاه صلاحية عرض المرتبات
function hr_employee_row(array $e, array $custody, array $rates)
{
    $row = [
        'id' => (int)$e['id'], 'code' => $e['code'], 'name' => $e['name'], 'title' => (string)$e['job_title'], 'dept_id' => $e['dept_id'] !== null ? (int)$e['dept_id'] : null,
        'is_manager' => (int)$e['is_manager'], 'hire_date' => $e['hire_date'], 'hr_status' => $e['hr_status'], 'active' => (int)$e['active'],
        'phone' => $e['phone'], 'national_id' => $e['national_id'], 'onboard' => (object)hr_json($e['hr_onboard']), 'offboard' => (object)hr_json($e['hr_offboard']),
        'items' => $custody[(int)$e['id']] ?? [],
    ];
    if (can('hr_salary')) {
        $salary = (float)$e['salary'];
        $social = $e['social_ins'] !== null ? (float)$e['social_ins'] : round($salary * $rates['social'] / 100, 2);
        $health = $e['health_ins'] !== null ? (float)$e['health_ins'] : round($salary * $rates['health'] / 100, 2);
        $row += ['salary' => $salary, 'social' => $social, 'health' => $health, 'social_custom' => $e['social_ins'] !== null, 'health_custom' => $e['health_ins'] !== null,
            'social_ins' => $e['social_ins'] !== null ? (float)$e['social_ins'] : null, 'health_ins' => $e['health_ins'] !== null ? (float)$e['health_ins'] : null,
            'total' => round($salary + $social + $health, 2)];
    }
    return $row;
}

function hr_org()
{
    need('hr_view');
    hr_refresh_onboarding();
    $custody = hr_custody_by_employee();
    $rates = hr_rates();
    $contracts = hr_contracts_by_employee();
    $accounts = array_column(q_all('SELECT employee_id, username FROM users WHERE employee_id IS NOT NULL'), 'username', 'employee_id');
    $map = function ($e) use ($custody, $rates, $contracts, $accounts) {
        return hr_employee_row($e, $custody, $rates) + ['contract' => hr_contract_summary($contracts[(int)$e['id']] ?? []), 'username' => $accounts[$e['id']] ?? null];
    };
    return [
        'depts' => array_map(function ($d) {
            return ['id' => (int)$d['id'], 'name' => $d['name'], 'parent_id' => $d['parent_id'] !== null ? (int)$d['parent_id'] : null];
        }, q_all('SELECT * FROM departments ORDER BY sort, id')),
        'employees' => array_map($map, q_all('SELECT * FROM employees WHERE active = 1 ORDER BY is_manager DESC, name')),
        'former' => array_map($map, q_all("SELECT * FROM employees WHERE hr_status = 'ترك العمل' ORDER BY id DESC LIMIT 200")),
        'rates' => can('hr_salary') ? $rates : null,
        'onboard' => HR_ONBOARD, 'offboard' => HR_OFFBOARD, 'reasons' => HR_LEAVE_REASONS, 'warn_days' => (int)cfg('hr_contract_warn_days'),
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
            fail('اختر الإدارة اللي هتبقى تابعة لها');
        }
        if ($id && in_array($parent, hr_subtree($id), true)) {
            fail('مينفعش الإدارة تبقى تابعة لنفسها أو لقسم تحتها');
        }
    }
    if ($id) {
        update('departments', $id, ['name' => $name, 'parent_id' => $parent]);
        $mgr = in('manager_id', '__keep');
        if ($mgr !== '__keep') {
            $mgr = (int)$mgr;
            if ($mgr && !q_val('SELECT id FROM employees WHERE id = ? AND dept_id = ? AND active = 1', [$mgr, $id])) {
                fail('مدير الإدارة لازم يكون من موظفينها');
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
        fail('مينفعش تحذف أعلى الشجرة');
    }
    if (q_val('SELECT COUNT(*) FROM departments WHERE parent_id = ?', [$d['id']])) {
        fail('الإدارة دي تحتها أقسام. انقلها لإدارة تانية الأول');
    }
    if (q_val('SELECT COUNT(*) FROM employees WHERE dept_id = ? AND active = 1', [$d['id']])) {
        fail('الإدارة دي فيها موظفين. سكّنهم في إدارة تانية الأول');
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
        fail('الموظف ده موقوف أو ترك العمل');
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
            fail('سكّن الموظف في إدارة الأول قبل ما تخليه مديرها');
        }
        if ($on) {
            q('UPDATE employees SET is_manager = 0 WHERE dept_id = ? AND id <> ?', [$deptId, $e['id']]);
        }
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
            fail('اكتب مبلغ صحيح');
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
            $what[] = $row['is_manager'] ? 'مدير الإدارة' : 'مش مدير';
        }
        if (array_intersect_key($row, ['salary' => 1, 'social_ins' => 1, 'health_ins' => 1])) {
            $what[] = 'تعديل المرتب/التأمينات';
        }
        log_activity('تسكين موظف', 'employee', $e['id'], $e['name'] . ' — ' . implode('، ', $what));
    }
    return ['ok' => true];
}

function hr_rates_save()
{
    need('hr_settings');
    $r = [];
    foreach (['social', 'health'] as $k) {
        $v = in($k);
        if (!is_numeric($v) || $v < 0 || $v > 100) {
            fail('النسبة من 0 لـ 100');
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
    $dept = hr_dept(in_int('dept_id'));
    if (!$dept) {
        fail('اختر الإدارة');
    }
    $title = in_str('title');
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
    $uid = in_int('user_id');
    if ($uid) {
        $u = q_one('SELECT id, employee_id FROM users WHERE id = ? AND active = 1', [$uid]);
        if (!$u || $u['employee_id']) {
            fail('الحساب ده مش موجود أو مربوط بموظف تاني');
        }
    }
    $items = array_values(array_unique(array_filter(array_map('intval', (array)in('items', [])))));
    if ($items) {
        need('edit'); // تسليم العهد نفسه صلاحية من نظام العهد
    }
    if (in_str('code', 64) !== '' && q_val('SELECT id FROM employees WHERE code = ?', [in_str('code', 64)])) {
        fail('كود الموظف مستخدم لموظف آخر');
    }
    db()->beginTransaction();
    $id = insert('employees', [
        'code' => in_str('code', 64), 'name' => $name, 'national_id' => $nid, 'phone' => in_str('phone', 32), 'email' => in_str('email'),
        'dept_id' => (int)$dept['id'], 'department' => $dept['name'], 'job_title' => $title, 'salary' => $salary, 'hire_date' => $hired,
        'hr_status' => 'تحت التعيين', 'hr_onboard' => json_encode(array_fill_keys(array_keys(HR_ONBOARD), false)), 'active' => 1, 'created_at' => now(),
    ]);
    if ($uid) {
        q('UPDATE users SET employee_id = ? WHERE id = ?', [$id, $uid]);
    }
    log_activity('تعيين موظف', 'employee', $id, $name . ' — ' . $title . ' — ' . $dept['name'] . ($uid ? ' — مربوط بحساب ' . q_val('SELECT username FROM users WHERE id = ?', [$uid]) : ''));
    $hid = null;
    if ($items) {
        // سند تسليم بالعهد، والأصناف بتبقى "جاري التوقيع" لحد ما إقرار الاستلام يترفع
        $hid = do_assign($id, array_map(function ($i) { return ['item_id' => $i]; }, $items), min($hired, today()), 'عهدة بداية العمل');
    }
    db()->commit();
    return ['employee_id' => $id, 'handover_id' => $hid];
}

function hr_onboard()
{
    need('hr_hire');
    $e = hr_employee(in_int('employee_id'));
    $key = in_str('key', 32);
    if ($e['hr_status'] !== 'تحت التعيين' || !isset(HR_ONBOARD[$key])) {
        fail('الموظف ده مش تحت التعيين، حدّث الصفحة');
    }
    $done = hr_json($e['hr_onboard']);
    $done[$key] = (bool)in('done');
    update('employees', $e['id'], ['hr_onboard' => json_encode($done)]);
    log_activity('إجراءات التعيين', 'employee', $e['id'], $e['name'] . ' — ' . HR_ONBOARD[$key] . ($done[$key] ? ' ✓' : ' (اتشالت العلامة)'));
    hr_refresh_onboarding();
    return ['ok' => true];
}

// ---------------------------------------------------------------- إنهاء الخدمة وإخلاء الطرف
function hr_leave_start()
{
    need('hr_leave');
    $e = hr_employee(in_int('employee_id'));
    if (!$e['active'] || !in_array($e['hr_status'], ['نشط', 'تحت التعيين'], true)) {
        fail('الموظف ده مش على رأس العمل أو بدأ إخلاء طرفه بالفعل');
    }
    $reason = in_str('reason', 64);
    if (!in_array($reason, HR_LEAVE_REASONS, true)) {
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
        fail('الموظف ده مش في إخلاء طرف');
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
        fail('الموظف ده مش في إخلاء طرف، حدّث الصفحة');
    }
    $off = hr_json($e['hr_offboard']);
    $off['checks'][$key] = (bool)in('done');
    update('employees', $e['id'], ['hr_offboard' => json_encode($off, JSON_UNESCAPED_UNICODE)]);
    log_activity('بنود إخلاء الطرف', 'employee', $e['id'], $e['name'] . ' — ' . HR_OFFBOARD[$key] . ($off['checks'][$key] ? ' ✓' : ' (اتشالت العلامة)'));
    return ['ok' => true];
}

// شهادة إخلاء الطرف: مابتطلعش غير لما مايبقاش مع الموظف أي عهدة (ولا مرتجع مستني توقيع) وكل البنود تتقفل
function hr_certify()
{
    need('hr_leave');
    $e = hr_employee(in_int('employee_id'));
    if ($e['hr_status'] !== 'إخلاء طرف') {
        fail('الموظف ده مش في إخلاء طرف');
    }
    $off = hr_json($e['hr_offboard']);
    foreach (HR_OFFBOARD as $k => $label) {
        if (empty($off['checks'][$k])) {
            fail('لسه البند ده ماتقفلش: ' . $label);
        }
    }
    $left = hr_custody_by_employee()[(int)$e['id']] ?? [];
    if ($left) {
        fail('لسه مع الموظف ' . count($left) . ' عهدة (أو مرتجع مستني رفع إقراره الموقّع)');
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

// حالة العقد الحالي: none (مفيش عقد) / open (غير محدد المدة) / ok / soon (قرب يخلص) / expired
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
        fail('الملف ماترفعش كامل، جرّب تاني');
    }
    $max = (int)cfg('scan_max_file_mb') * 1048576;
    if ($f['size'] <= 0 || $f['size'] > $max) {
        fail('حجم الملف لازم يكون أقل من ' . cfg('scan_max_file_mb') . ' ميجا');
    }
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    $ext = ['application/pdf' => 'pdf', 'image/jpeg' => 'jpg', 'image/png' => 'png'][$mime] ?? null;
    if (!$ext) {
        fail('الملف لازم يكون PDF أو صورة JPG / PNG');
    }
    $rel = 'hr/' . (int)$empId;
    $dir = attachments_dir() . '/' . $rel;
    if (!is_dir($dir) && !@mkdir($dir, 0750, true)) {
        fail('تعذر إنشاء فولدر ملفات الموظفين على السيرفر', 500);
    }
    $name = bin2hex(random_bytes(12)) . '.' . $ext;
    if (!move_uploaded_file($f['tmp_name'], "$dir/$name")) {
        fail('تعذر حفظ الملف على السيرفر', 500);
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
    hr_refresh_onboarding();
    $e = hr_employee(in_int('id'));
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
            fail('الحساب ده مربوط بموظف تاني');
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
    // العقد الموقّع بيقفل بند "توقيع عقد العمل" في إجراءات التعيين، وأول عقد بيحدد تاريخ التعيين لو مش متسجل
    $set = [];
    if ($e['hr_status'] === 'تحت التعيين') {
        $on = hr_json($e['hr_onboard']);
        $on['contract'] = true;
        $set['hr_onboard'] = json_encode($on);
    }
    if (!$e['hire_date']) {
        $set['hire_date'] = $start;
    }
    if ($set) {
        update('employees', $e['id'], $set);
    }
    log_activity($count ? 'تجديد عقد' : 'رفع عقد العمل', 'employee', $e['id'], $e['name'] . ' — من ' . $start . ($end ? ' لحد ' . $end : ' (غير محدد المدة)') . ($count ? ' — التجديد رقم ' . $count : ''));
    hr_refresh_onboarding();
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
        fail('تقدر تحذف آخر عقد بس (لو اترفع بالغلط)');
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
        fail('الملف غير موجود على السيرفر', 404);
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
