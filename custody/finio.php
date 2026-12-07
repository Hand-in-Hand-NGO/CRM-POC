<?php
// ملف Excel لنظام المشتريات والمصروفات: نسخة كاملة (إعدادات الطلبات، اللجنة والمنفذون، الطلبات وبنودها،
// وطلبات الصيانة والمرفقات للمراجعة)، والاستيراد بنفس الأوراق على محرك dataio.php (المعاينة ثم التأكيد).
// الاستيراد إضافة فقط: قيم قوائم جديدة، أعضاء لجنة/منفذون، وطلبات برقم جديد (لاسترجاع نسخة احتياطية) ببنودها.
// الطلب الموجود لا يتعدل من الملف أبدًا: دورته (الموافقات والتنفيذ) من شاشة الطلبات فقط.

const FINX_ROLES = ['committee' => 'عضو لجنة', 'executors' => 'منفّذ طلبات'];

function finx_spec()
{
    $ro = function ($key, $title, $width = 16, $kind = 'text') {
        return ['key' => $key, 'title' => $title . ' (للقراءة فقط)', 'head' => 'ro', 'kind' => $kind, 'width' => $width];
    };
    $lists = array_values(array_map(function ($d) { return $d['label']; }, FIN_LISTS));
    $spec = [];
    $spec['lists'] = ['name' => 'قوائم الطلبات', 'cols' => [
        ['key' => 'list', 'title' => 'القائمة *', 'head' => 'req', 'kind' => 'list', 'list' => $lists, 'width' => 22],
        ['key' => 'value', 'title' => 'القيمة *', 'head' => 'req', 'width' => 26, 'max' => 100, 'help' => 'قيمة جديدة تُضاف في آخر القائمة. القيم الموجودة لا تتغير ولا تُحذف'],
    ]];
    $spec['people'] = ['name' => 'اللجنة والمنفذون', 'cols' => [
        ['key' => 'role', 'title' => 'الدور *', 'head' => 'req', 'kind' => 'list', 'list' => array_values(FINX_ROLES), 'width' => 16],
        ['key' => 'username', 'title' => 'اسم الدخول *', 'head' => 'req', 'width' => 18, 'ltr' => true, 'help' => 'اسم دخول مستخدم نشط في النظام'],
        $ro('name', 'الاسم', 24),
    ]];
    $spec['requests'] = ['name' => 'الطلبات', 'cols' => [
        ['key' => 'req_no', 'title' => 'رقم الطلب *', 'head' => 'req', 'width' => 17, 'ltr' => true, 'max' => 20,
            'help' => 'ثابت ولا يتكرر. الطلب الموجود بنفس الرقم لا يتغير من الملف. رقم جديد = طلب جديد (مثلًا لاسترجاع نسخة احتياطية)'],
        ['key' => 'kind', 'title' => 'النوع *', 'head' => 'req', 'kind' => 'list', 'list' => array_values(PR_KINDS), 'width' => 16],
        ['key' => 'category', 'title' => 'التصنيف', 'width' => 18, 'max' => 100],
        ['key' => 'employee_code', 'title' => 'كود الموظف', 'width' => 14, 'ltr' => true, 'help' => 'مقدم الطلب. كود موظف موجود في النظام'],
        ['key' => 'purpose', 'title' => 'السبب / الغرض *', 'head' => 'req', 'width' => 34, 'max' => 2000],
        ['key' => 'needed_by', 'title' => 'مطلوب قبل', 'kind' => 'date', 'width' => 13],
        ['key' => 'status', 'title' => 'الحالة', 'kind' => 'list', 'list' => array_values(PR_STATUSES), 'width' => 20,
            'help' => 'للطلب الجديد فقط. فارغ = يبدأ الدورة من «بانتظار موافقة المدير»'],
        ['key' => 'assigned_to', 'title' => 'المنفّذ (اسم الدخول)', 'width' => 18, 'ltr' => true, 'help' => 'مطلوب إذا كانت الحالة «بانتظار التنفيذ»'],
        ['key' => 'created_at', 'title' => 'تاريخ الطلب', 'kind' => 'date', 'width' => 13, 'help' => 'للطلب الجديد فقط. فارغ = اليوم'],
        $ro('employee_name', 'الموظف', 24),
        $ro('created_by', 'سجّله', 18),
        $ro('total', 'الإجمالي', 12, 'number'),
        $ro('manager', 'موافقة المدير', 20),
        $ro('committee', 'قرار اللجنة', 20),
        $ro('committee_note', 'ملاحظات اللجنة', 24),
        $ro('done', 'التنفيذ', 20),
        $ro('rejected', 'الرفض', 26),
        $ro('maint_id', 'طلب الصيانة', 11, 'number'),
        $ro('files', 'المرفقات', 10, 'number'),
    ]];
    $spec['lines'] = ['name' => 'بنود الطلبات', 'cols' => [
        ['key' => 'req_no', 'title' => 'رقم الطلب *', 'head' => 'req', 'width' => 17, 'ltr' => true, 'max' => 20, 'help' => 'رقم طلب جديد في ورقة «الطلبات»'],
        ['key' => 'description', 'title' => 'البيان *', 'head' => 'req', 'width' => 34, 'max' => 500],
        ['key' => 'qty', 'title' => 'الكمية', 'kind' => 'number', 'width' => 9, 'help' => 'فارغ = 1'],
        ['key' => 'unit', 'title' => 'الوحدة', 'width' => 11, 'max' => 40],
        ['key' => 'price', 'title' => 'السعر / المبلغ', 'kind' => 'number', 'width' => 13, 'help' => 'طلب الشراء: سعر الوحدة التقديري. الاسترداد: المبلغ المدفوع'],
        ['key' => 'spent_on', 'title' => 'تاريخ الصرف', 'kind' => 'date', 'width' => 13, 'help' => 'للاسترداد'],
        ['key' => 'notes', 'title' => 'ملاحظات', 'width' => 24, 'max' => 500],
        $ro('files', 'فواتير', 9, 'number'),
    ]];
    $spec['maint'] = ['name' => 'طلبات الصيانة (للقراءة فقط)', 'readonly' => true, 'cols' => array_map(function ($c) use ($ro) {
        return $ro($c[0], $c[1], $c[2]);
    }, [['id', 'رقم الطلب', 10], ['item_code', 'كود الأصل', 14], ['item_name', 'الصنف', 22], ['employee_code', 'كود الموظف', 14], ['employee_name', 'الموظف', 24],
        ['problem', 'المشكلة', 30], ['category', 'نوع العطل', 18], ['priority', 'الأولوية', 10], ['status', 'الحالة', 18], ['fault', 'العطل', 24],
        ['response', 'الرد', 24], ['created_at', 'تاريخ الطلب', 18], ['closed_at', 'تاريخ الإغلاق', 18]])];
    $spec['files'] = ['name' => 'المرفقات (للقراءة فقط)', 'readonly' => true, 'cols' => array_map(function ($c) use ($ro) {
        return $ro($c[0], $c[1], $c[2]);
    }, [['req_no', 'رقم الطلب', 17], ['line', 'البيان', 28], ['file_name', 'الملف', 26], ['size', 'الحجم (ك.ب)', 11], ['uploaded_by', 'رفعه', 18], ['uploaded_at', 'وقت الرفع', 18]])];
    return $spec;
}

function finx_info_lines()
{
    return [
        '1. الشكل مطابق تمامًا لتصدير النظام: أسماء الأوراق والأعمدة وترتيبها نفسها. لا تغيّر أسماء الأوراق ولا عناوين الأعمدة ولا ترتيبها، ولا تحذف ورقة «تعليمات».',
        '2. الاستيراد إضافة فقط: قيمة جديدة في قائمة، عضو لجنة أو منفّذ جديد، أو طلب برقم جديد ببنوده. لا يُحذف ولا يُعدَّل أي شيء موجود.',
        '3. العناوين الخضراء المعلَّمة بـ * مطلوبة، والزرقاء اختيارية، والرمادية (للقراءة فقط) يملؤها النظام ويُتجاهل أي تعديل فيها.',
        '4. الطلب الموجود (نفس رقم الطلب) لا يتغير من الملف أبدًا، وكذلك بنوده: الموافقات والتنفيذ تتم من شاشة الطلبات فقط.',
        '5. الطلب الجديد يحتاج بندًا واحدًا على الأقل في ورقة «بنود الطلبات» بنفس رقم الطلب.',
        '6. حالة الطلب الجديد: فارغ = يبدأ الدورة من «بانتظار موافقة المدير». ويمكن كتابة حالته كما في النسخة الاحتياطية، وفي «بانتظار التنفيذ» يُكتب المنفّذ.',
        '7. أسماء من وافق ورفض ونفّذ لا تُستورد (للقراءة فقط)، وتُسجَّل الطلبات المستوردة في سجل النشاط باسم من استوردها.',
        '8. التواريخ بالشكل 2026-10-29 (سنة-شهر-يوم). ويُقبل أيضًا 29/10/2026 أو تاريخ Excel عادي.',
        '9. ملفات الفواتير والمرفقات نفسها لا تكون داخل Excel: ورقة «المرفقات» للمراجعة فقط، والملفات في فولدر المرفقات على الخادم (ضمن النسخة الاحتياطية للخادم).',
        '10. قبل الحفظ يعرض النظام معاينة: الجديد والموجود والأخطاء برقم الصف والعمود. وإذا وُجد خطأ واحد لا يُحفظ أي شيء.',
    ];
}

function finx_export_rows()
{
    $out = ['lists' => [], 'people' => []];
    foreach (fin_lists() as $k => $vals) {
        foreach ($vals as $v) {
            $out['lists'][] = ['list' => FIN_LISTS[$k]['label'], 'value' => $v];
        }
    }
    $users = array_column(q_all('SELECT id, name, username FROM users'), null, 'id');
    foreach (fin_people() as $k => $ids) {
        foreach ($ids as $id) {
            $out['people'][] = ['role' => FINX_ROLES[$k], 'username' => $users[$id]['username'] ?? '', 'name' => $users[$id]['name'] ?? ''];
        }
    }
    $nm = function ($id) use ($users) { return $id ? ($users[$id]['name'] ?? '') : ''; };
    $at = function ($name, $when, $note = '') { return $name === '' && !$when ? '' : trim($name . ($when ? ' — ' . $when : '') . ($note ? ' — ' . $note : '')); };
    $reqs = q_all('SELECT r.*, e.code AS employee_code, e.name AS employee_name,
            (SELECT COUNT(*) FROM purchase_request_files f WHERE f.request_id = r.id) AS files
        FROM purchase_requests r LEFT JOIN employees e ON e.id = r.employee_id ORDER BY r.id');
    $lines = q_all('SELECT it.*, r.req_no, (SELECT COUNT(*) FROM purchase_request_files f WHERE f.item_id = it.id) AS files
        FROM purchase_request_items it JOIN purchase_requests r ON r.id = it.request_id ORDER BY r.id, it.id');
    $totals = [];
    foreach ($lines as $l) {
        $totals[$l['request_id']] = ($totals[$l['request_id']] ?? 0) + (float)$l['qty'] * (float)$l['est_price'];
    }
    $out['requests'] = array_map(function ($r) use ($nm, $at, $users, $totals) {
        return ['req_no' => $r['req_no'], 'kind' => PR_KINDS[$r['kind']] ?? $r['kind'], 'category' => $r['category'], 'employee_code' => $r['employee_code'],
            'purpose' => $r['purpose'], 'needed_by' => $r['needed_by'], 'status' => pr_status_label($r['kind'], $r['status']),
            'assigned_to' => $r['assigned_to'] ? ($users[$r['assigned_to']]['username'] ?? '') : '', 'created_at' => substr($r['created_at'], 0, 10),
            'employee_name' => $r['employee_name'], 'created_by' => $nm($r['user_id']), 'total' => round($totals[$r['id']] ?? 0, 2),
            'manager' => $at($nm($r['manager_user_id']), $r['manager_at'], $r['manager_note']), 'committee' => $at($nm($r['committee_user_id']), $r['committee_at']),
            'committee_note' => $r['committee_note'], 'done' => $at($nm($r['done_by']), $r['done_at'], $r['done_note']),
            'rejected' => $at($nm($r['rejected_by']), $r['rejected_at'], $r['reject_reason']), 'maint_id' => $r['maint_id'], 'files' => $r['files']];
    }, $reqs);
    $out['lines'] = array_map(function ($l) {
        return ['req_no' => $l['req_no'], 'description' => $l['description'], 'qty' => $l['qty'], 'unit' => $l['unit'], 'price' => $l['est_price'],
            'spent_on' => $l['spent_on'], 'notes' => $l['notes'], 'files' => $l['files']];
    }, $lines);
    $out['maint'] = array_map(function ($m) {
        return ['id' => $m['id'], 'item_code' => $m['item_code'], 'item_name' => $m['item_name'], 'employee_code' => $m['employee_code'], 'employee_name' => $m['employee_name'],
            'problem' => $m['problem'], 'category' => $m['category'], 'priority' => $m['priority'], 'status' => MAINT_STATUSES[$m['status']] ?? $m['status'],
            'fault' => $m['fault'], 'response' => $m['response'], 'created_at' => $m['created_at'], 'closed_at' => $m['closed_at']];
    }, q_all('SELECT m.*, i.code AS item_code, i.name AS item_name, e.code AS employee_code, e.name AS employee_name
        FROM maintenance_requests m LEFT JOIN items i ON i.id = m.item_id LEFT JOIN employees e ON e.id = m.employee_id ORDER BY m.id'));
    $out['files'] = array_map(function ($f) {
        return ['req_no' => $f['req_no'], 'line' => $f['item_id'] ? $f['line'] : 'مرفق عام', 'file_name' => $f['file_name'], 'size' => $f['size'] ? max(0.1, round($f['size'] / 1024, 1)) : '',
            'uploaded_by' => $f['uploaded_by_name'], 'uploaded_at' => $f['uploaded_at']];
    }, q_all('SELECT f.*, r.req_no, it.description AS line, u.name AS uploaded_by_name FROM purchase_request_files f
        JOIN purchase_requests r ON r.id = f.request_id LEFT JOIN purchase_request_items it ON it.id = f.item_id
        LEFT JOIN users u ON u.id = f.uploaded_by ORDER BY r.id, f.id'));
    return $out;
}

// قيم صف بعد التحقق، أو null لو فيه خطأ في أي خلية
function finx_row(DxPlan $P, $key, array $r, array $keys)
{
    $C = dx_cols_by_key($key);
    $v = [];
    $bad = false;
    foreach ($keys as $k) {
        $v[$k] = $P->val($key, $r, $C[$k]);
        $bad = $bad || $v[$k] === null;
    }
    return $bad ? null : $v;
}

function finx_plan(array $data, $mode)
{
    $P = new DxPlan($mode);
    $P->date1904 = !empty($data['date1904']);
    $P->ops = ['list_add' => [], 'people_add' => [], 'req_new' => []];

    // ---------- القوائم
    $listKey = array_flip(array_map(function ($d) { return $d['label']; }, FIN_LISTS));
    $have = fin_lists();
    foreach ($data['sheets']['lists'] ?? [] as $r) {
        $n = $r['row'];
        if (!($v = finx_row($P, 'lists', $r, ['list', 'value']))) {
            continue;
        }
        if ($v['list'] === '' || $v['value'] === '') {
            $P->err('lists', $n, $v['list'] === '' ? 'list' : 'value', $v['list'] === '' ? 'القائمة مطلوبة' : 'القيمة مطلوبة');
            continue;
        }
        $k = $listKey[$v['list']];
        if (in_array($v['value'], $have[$k], true)) {
            $P->counts['lists']['same']++;
            continue;
        }
        $have[$k][] = $v['value'];
        $P->ops['list_add'][] = ['list' => $k, 'value' => $v['value']];
        $P->counts['lists']['new']++;
        $P->rec('new', 'lists', $n, [$v['list'], $v['value']]);
    }

    // ---------- اللجنة والمنفذون
    $byUser = array_column(q_all('SELECT id, name, username, active FROM users'), null, 'username');
    $roleKey = array_flip(FINX_ROLES);
    $people = fin_people();
    foreach ($data['sheets']['people'] ?? [] as $r) {
        $n = $r['row'];
        if (!($v = finx_row($P, 'people', $r, ['role', 'username']))) {
            continue;
        }
        if ($v['role'] === '' || $v['username'] === '') {
            $P->err('people', $n, $v['role'] === '' ? 'role' : 'username', $v['role'] === '' ? 'الدور مطلوب' : 'اسم الدخول مطلوب');
            continue;
        }
        $u = $byUser[$v['username']] ?? null;
        if (!$u || !(int)$u['active']) {
            $P->err('people', $n, 'username', $u ? 'المستخدم «' . $v['username'] . '» موقوف' : 'لا يوجد مستخدم باسم الدخول «' . $v['username'] . '»');
            continue;
        }
        $k = $roleKey[$v['role']];
        if (in_array((int)$u['id'], $people[$k], true)) {
            $P->counts['people']['same']++;
            continue;
        }
        $people[$k][] = (int)$u['id'];
        $P->ops['people_add'][] = ['role' => $k, 'user_id' => (int)$u['id']];
        $P->counts['people']['new']++;
        $P->rec('new', 'people', $n, [$v['role'], $u['name']]);
    }

    // ---------- الطلبات (الجديدة فقط)
    $existing = array_fill_keys(array_column(q_all('SELECT req_no FROM purchase_requests'), 'req_no'), true);
    $emps = [];
    foreach (q_all("SELECT id, code, name FROM employees WHERE code IS NOT NULL AND code <> ''") as $e) {
        $emps[$e['code']] = $e;
    }
    $empUser = array_column(q_all('SELECT id, employee_id FROM users WHERE employee_id IS NOT NULL AND active = 1'), 'id', 'employee_id');
    $kindKey = array_flip(PR_KINDS);
    $statusKey = array_flip(PR_STATUSES);
    $new = $seen = [];
    foreach ($data['sheets']['requests'] ?? [] as $r) {
        $n = $r['row'];
        if (!($v = finx_row($P, 'requests', $r, ['req_no', 'kind', 'category', 'employee_code', 'purpose', 'needed_by', 'status', 'assigned_to', 'created_at']))) {
            continue;
        }
        if ($v['req_no'] === '') {
            $P->err('requests', $n, 'req_no', 'رقم الطلب مطلوب');
            continue;
        }
        if (isset($seen[$v['req_no']])) {
            $P->err('requests', $n, 'req_no', 'رقم الطلب «' . $v['req_no'] . '» متكرر في الملف (صف ' . $seen[$v['req_no']] . ')');
            continue;
        }
        $seen[$v['req_no']] = $n;
        if (isset($existing[$v['req_no']])) {
            $P->counts['requests']['same']++;
            continue;
        }
        foreach (['kind' => 'النوع مطلوب', 'purpose' => 'السبب / الغرض مطلوب'] as $k => $msg) {
            if ($v[$k] === '') {
                $P->err('requests', $n, $k, $msg);
                continue 2;
            }
        }
        $emp = null;
        if ($v['employee_code'] !== '' && !($emp = $emps[$v['employee_code']] ?? null)) {
            $P->err('requests', $n, 'employee_code', 'لا يوجد موظف بالكود «' . $v['employee_code'] . '»');
            continue;
        }
        $status = $v['status'] !== '' ? $statusKey[$v['status']] : 'manager';
        $assigned = null;
        if ($v['assigned_to'] !== '') {
            $u = $byUser[$v['assigned_to']] ?? null;
            if (!$u || !(int)$u['active']) {
                $P->err('requests', $n, 'assigned_to', $u ? 'المستخدم «' . $v['assigned_to'] . '» موقوف' : 'لا يوجد مستخدم باسم الدخول «' . $v['assigned_to'] . '»');
                continue;
            }
            $assigned = (int)$u['id'];
        }
        if ($status === 'exec' && !$assigned) {
            $P->err('requests', $n, 'assigned_to', 'اكتب المنفّذ للطلب «بانتظار التنفيذ»');
            continue;
        }
        $created = $v['created_at'] !== '' ? $v['created_at'] . ' ' . date('H:i:s') : now();
        $new[$v['req_no']] = ['row' => $n, 'lines' => [], 'data' => [
            'req_no' => $v['req_no'], 'kind' => $kindKey[$v['kind']], 'category' => $v['category'] ?: null, 'employee_id' => $emp ? (int)$emp['id'] : null,
            'user_id' => $emp && isset($empUser[$emp['id']]) ? (int)$empUser[$emp['id']] : (int)current_user()['id'],
            'purpose' => $v['purpose'], 'needed_by' => $v['needed_by'] ?: null, 'status' => $status,
            'assigned_to' => in_array($status, ['exec', 'done'], true) ? $assigned : null, 'created_at' => $created, 'updated_at' => now()]];
    }

    // ---------- البنود: للطلبات الجديدة في الملف فقط
    foreach ($data['sheets']['lines'] ?? [] as $r) {
        $n = $r['row'];
        if (!($v = finx_row($P, 'lines', $r, ['req_no', 'description', 'qty', 'unit', 'price', 'spent_on', 'notes']))) {
            continue;
        }
        if ($v['req_no'] === '' || $v['description'] === '') {
            $P->err('lines', $n, $v['req_no'] === '' ? 'req_no' : 'description', $v['req_no'] === '' ? 'رقم الطلب مطلوب' : 'البيان مطلوب');
            continue;
        }
        if (isset($existing[$v['req_no']])) {
            $P->counts['lines']['same']++;
            continue;
        }
        if (!isset($new[$v['req_no']])) {
            $P->err('lines', $n, 'req_no', 'الطلب «' . $v['req_no'] . '» غير موجود في النظام ولا في ورقة «الطلبات»' . (isset($seen[$v['req_no']]) ? ' (في صفه خطأ)' : ''));
            continue;
        }
        $new[$v['req_no']]['lines'][] = ['description' => $v['description'], 'qty' => $v['qty'] === '' ? 1 : (float)$v['qty'], 'unit' => $v['unit'] ?: null,
            'est_price' => $v['price'] === '' ? null : (float)$v['price'], 'spent_on' => $v['spent_on'] ?: null, 'notes' => $v['notes'] ?: null];
        $P->counts['lines']['new']++;
    }
    foreach ($new as $no => $req) {
        if (!$req['lines']) {
            $P->err('requests', $req['row'], 'req_no', 'الطلب الجديد «' . $no . '» ليس له بنود في ورقة «بنود الطلبات»');
            continue;
        }
        $P->ops['req_new'][] = $req;
        $P->counts['requests']['new']++;
        $P->rec('new', 'requests', $req['row'], [$no, $req['data']['purpose']]);
    }
    return $P;
}

function finx_apply(DxPlan $P, $fileName)
{
    $note = ' — استيراد Excel';
    if ($P->ops['list_add']) {
        $lists = fin_lists();
        foreach ($P->ops['list_add'] as $op) {
            if (!in_array($op['value'], $lists[$op['list']], true)) {
                $lists[$op['list']][] = $op['value'];
            }
        }
        meta_put('fin_lists', json_encode($lists, JSON_UNESCAPED_UNICODE));
    }
    if ($P->ops['people_add']) {
        $people = fin_people();
        foreach ($P->ops['people_add'] as $op) {
            $people[$op['role']] = array_values(array_unique(array_merge($people[$op['role']], [$op['user_id']])));
        }
        meta_put('fin_people', json_encode($people));
    }
    if ($P->ops['list_add'] || $P->ops['people_add']) {
        log_activity('تعديل إعدادات الطلبات', null, null, count($P->ops['list_add']) . ' قيمة جديدة في القوائم، ' . count($P->ops['people_add']) . ' عضو لجنة/منفّذ' . $note);
    }
    foreach ($P->ops['req_new'] as $req) {
        $id = insert('purchase_requests', $req['data']);
        foreach ($req['lines'] as $it) {
            insert('purchase_request_items', $it + ['request_id' => $id]);
        }
        log_activity(PR_KINDS[$req['data']['kind']], 'purchase', $id, $req['data']['req_no'] . ' — ' . count($req['lines']) . ' سطر — '
            . pr_status_label($req['data']['kind'], $req['data']['status']) . $note);
    }
    return [];
}
