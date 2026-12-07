<?php
// ملف Excel لنظام الـ HR: نسخة كاملة (الإدارات، الموظفين، الوظائف الشاغرة، والعقود والأوراق للمراجعة)،
// والاستيراد بنفس الأوراق. نفس محرك dataio.php (المعاينة ثم التأكيد)، والإدارة بتتعرّف بمسارها الكامل في الشجرة.

const HRX_PATH_SEP = ' / ';

function hrx_spec()
{
    $ro = function ($key, $title, $width = 16, $kind = 'text') {
        return ['key' => $key, 'title' => $title . ' (للقراءة فقط)', 'head' => 'ro', 'kind' => $kind, 'width' => $width];
    };
    $yn = ['نعم', 'لا'];
    $spec = [];
    $spec['departments'] = ['name' => 'الإدارات', 'cols' => [
        ['key' => 'name', 'title' => 'اسم الإدارة *', 'head' => 'req', 'width' => 24, 'help' => 'مطلوب. لا يتكرر تحت الإدارة الأعلى نفسها'],
        ['key' => 'parent', 'title' => 'الإدارة الأعلى (المسار)', 'width' => 36,
            'help' => 'المسار الكامل للإدارة الأعلى مفصولًا بـ « / »، مثل: الإدارة العامة / الهندسة. فارغ = إدارة رئيسية في أعلى الشجرة'],
        ['key' => 'sort', 'title' => 'الترتيب', 'kind' => 'number', 'width' => 9],
        $ro('path', 'المسار الكامل', 40),
        $ro('managers', 'المديرون', 26),
        $ro('employees', 'عدد الموظفين', 12, 'number'),
    ]];
    $spec['employees'] = ['name' => 'الموظفين', 'cols' => [
        ['key' => 'code', 'title' => 'كود الموظف *', 'head' => 'req', 'width' => 14, 'ltr' => true, 'max' => 64, 'help' => 'ثابت ولا يتكرر. به يُعرَّف الموظف عند إعادة الرفع'],
        ['key' => 'name', 'title' => 'الاسم *', 'head' => 'req', 'width' => 28, 'help' => 'مطلوب للموظف الجديد'],
        ['key' => 'national_id', 'title' => 'الرقم القومي', 'width' => 18, 'ltr' => true, 'max' => 32, 'help' => 'نص (14 رقم)'],
        ['key' => 'dept', 'title' => 'الإدارة (المسار)', 'width' => 36, 'help' => 'المسار الكامل للإدارة كما في ورقة «الإدارات». يكفي الاسم إذا لم يتكرر في الشجرة. فارغ = غير مسكّن'],
        ['key' => 'job_title', 'title' => 'المسمى الوظيفي', 'width' => 20],
        ['key' => 'is_manager', 'title' => 'مدير الإدارة', 'kind' => 'list', 'list' => $yn, 'width' => 11, 'help' => 'نعم = من مديري إدارته. يتطلب إدارة'],
        ['key' => 'hire_date', 'title' => 'تاريخ التعيين', 'kind' => 'date', 'width' => 13],
        ['key' => 'hr_status', 'title' => 'الحالة', 'kind' => 'list', 'list' => HR_STATUSES, 'width' => 12,
            'help' => 'للموظف الجديد فقط (فارغ = نشط). تغيير حالة موظف موجود يتم من «إنهاء الخدمة»، ولا يتغير من الملف'],
        ['key' => 'branch', 'title' => 'الفرع', 'width' => 16],
        ['key' => 'phone', 'title' => 'الموبايل', 'width' => 15, 'ltr' => true, 'max' => 32, 'help' => 'نص، حتى لا يضيع الصفر في البداية'],
        ['key' => 'email', 'title' => 'البريد الإلكتروني', 'width' => 24, 'ltr' => true],
        ['key' => 'notes', 'title' => 'ملاحظات', 'width' => 24, 'max' => 2000],
        $ro('account', 'حساب المستخدم', 16),
        $ro('active_count', 'أصناف في عهدته', 14, 'number'),
        $ro('created_at', 'تاريخ الإضافة', 18),
    ]];
    $spec['positions'] = ['name' => 'الوظائف الشاغرة', 'cols' => [
        ['key' => 'dept', 'title' => 'الإدارة (المسار) *', 'head' => 'req', 'width' => 36, 'help' => 'إدارة موجودة أو جديدة في ورقة «الإدارات»'],
        ['key' => 'title', 'title' => 'المسمى الوظيفي *', 'head' => 'req', 'width' => 24],
        ['key' => 'is_manager', 'title' => 'وظيفة مدير', 'kind' => 'list', 'list' => $yn, 'width' => 11],
        ['key' => 'notes', 'title' => 'ملاحظات', 'width' => 24, 'max' => 2000],
        $ro('created_at', 'تاريخ الإضافة', 18),
    ]];
    $spec['contracts'] = ['name' => 'العقود (للقراءة فقط)', 'readonly' => true, 'cols' => array_map(function ($c) use ($ro) {
        return $ro($c[0], $c[1], $c[2]);
    }, [['employee_code', 'كود الموظف', 14], ['employee_name', 'الموظف', 26], ['kind', 'النوع', 12], ['start_date', 'من', 12], ['end_date', 'إلى', 12],
        ['notes', 'ملاحظات', 24], ['file_name', 'الملف', 24], ['uploaded_by', 'رفعه', 16], ['uploaded_at', 'وقت الرفع', 18]])];
    $spec['docs'] = ['name' => 'الأوراق (للقراءة فقط)', 'readonly' => true, 'cols' => array_map(function ($c) use ($ro) {
        return $ro($c[0], $c[1], $c[2]);
    }, [['employee_code', 'كود الموظف', 14], ['employee_name', 'الموظف', 26], ['kind', 'نوع المستند', 22], ['title', 'الوصف', 20], ['expires_on', 'ينتهي في', 12],
        ['file_name', 'الملف', 24], ['uploaded_by', 'رفعه', 16], ['uploaded_at', 'وقت الرفع', 18]])];
    return $spec;
}

function hrx_info_lines()
{
    return [
        '1. الشكل مطابق تمامًا لتصدير النظام: أسماء الأوراق والأعمدة وترتيبها نفسها. لا تغيّر أسماء الأوراق ولا عناوين الأعمدة ولا ترتيبها، ولا تحذف ورقة «تعليمات».',
        '2. أضف السجلات الجديدة في صفوف جديدة. اترك الصفوف الموجودة كما هي أو احذفها من الملف، ولن تُحذف من النظام.',
        '3. العناوين الخضراء المعلَّمة بـ * مطلوبة للسجل الجديد، والزرقاء اختيارية، والرمادية (للقراءة فقط) يملؤها النظام ويُتجاهل أي تعديل فيها.',
        '4. الإدارة تُكتب بمسارها الكامل في الشجرة مفصولًا بـ « / »، مثل: الإدارة العامة / الهندسة / الصيانة. ويكفي الاسم وحده إذا لم يتكرر في الشجرة.',
        '5. إدارة جديدة: اكتب اسمها والإدارة الأعلى في ورقة «الإدارات». يمكن أن تكون الإدارة الأعلى جديدة في الملف نفسه.',
        '6. التواريخ بالشكل 2026-10-29 (سنة-شهر-يوم). ويُقبل أيضًا 29/10/2026 أو تاريخ Excel عادي.',
        '7. الأكواد وأرقام الهاتف والرقم القومي تُكتب كنص حتى لا تضيع الأصفار في أولها.',
        '8. الخلية الفارغة تعني «بدون تغيير» ولا تحذف قيمة موجودة. وغياب أي سجل من الملف لا يحذفه من النظام.',
        '9. حالة الموظف (نشط / إخلاء طرف / ترك العمل) تُكتب للموظف الجديد فقط. تغييرها لموظف موجود يتم من «إنهاء الخدمة» بخطواته.',
        '10. ملفات العقود والأوراق نفسها لا تكون داخل Excel: ورقتا «العقود» و«الأوراق» للمراجعة فقط، والملفات في فولدر المرفقات على الخادم (ضمن النسخة الاحتياطية للخادم).',
        '11. قبل الحفظ يعرض النظام معاينة: الجديد والموجود والتعديلات والأخطاء برقم الصف والعمود. وإذا وُجد خطأ واحد لا يُحفظ أي شيء.',
        '12. الوضع الافتراضي «إضافة سجلات جديدة فقط». تحديث السجلات الموجودة خيار منفصل بصلاحية خاصة، ويظهر فيه كل تعديل قبل التأكيد.',
    ];
}

// المسار الكامل لكل إدارة: id => 'أ / ب / ج'
function hrx_dept_paths(array $depts)
{
    $byId = array_column($depts, null, 'id');
    $out = [];
    foreach ($byId as $id => $d) {
        $names = [];
        $seen = [];
        for ($x = $d; $x && !isset($seen[$x['id']]); $x = $x['parent_id'] ? ($byId[$x['parent_id']] ?? null) : null) {
            $seen[$x['id']] = true;
            array_unshift($names, $x['name']);
        }
        $out[(int)$id] = implode(HRX_PATH_SEP, $names);
    }
    return $out;
}

function hrx_norm_path($p)
{
    $parts = array_filter(array_map('trim', preg_split('~\s*/\s*~u', (string)$p)), 'strlen');
    return implode(HRX_PATH_SEP, $parts);
}

function hrx_export_rows()
{
    $depts = q_all('SELECT * FROM departments ORDER BY sort, id');
    $paths = hrx_dept_paths($depts);
    $mgrs = $counts = [];
    foreach (q_all('SELECT id, name, dept_id, is_manager FROM employees WHERE active = 1 AND dept_id IS NOT NULL') as $e) {
        $counts[$e['dept_id']] = ($counts[$e['dept_id']] ?? 0) + 1;
        if ($e['is_manager']) {
            $mgrs[$e['dept_id']][] = $e['name'];
        }
    }
    $out = [];
    $rows = array_map(function ($d) use ($paths, $mgrs, $counts) {
        return ['name' => $d['name'], 'parent' => $d['parent_id'] ? ($paths[(int)$d['parent_id']] ?? '') : '', 'sort' => $d['sort'],
            'path' => $paths[(int)$d['id']], 'managers' => implode('، ', $mgrs[$d['id']] ?? []), 'employees' => $counts[$d['id']] ?? 0];
    }, $depts);
    // الأعلى قبل اللي تحته، علشان الملف يترفع تاني زي ما هو
    usort($rows, function ($a, $b) { return strcmp($a['path'], $b['path']); });
    $out['departments'] = $rows;
    $out['employees'] = array_map(function ($e) use ($paths) {
        return ['code' => $e['code'], 'name' => $e['name'], 'national_id' => $e['national_id'], 'dept' => $e['dept_id'] ? ($paths[(int)$e['dept_id']] ?? '') : '',
            'job_title' => $e['job_title'], 'is_manager' => $e['is_manager'] ? 'نعم' : 'لا', 'hire_date' => $e['hire_date'], 'hr_status' => $e['hr_status'],
            'branch' => $e['branch'], 'phone' => $e['phone'], 'email' => $e['email'], 'notes' => $e['notes'], 'account' => $e['username'],
            'active_count' => $e['active_count'], 'created_at' => $e['created_at']];
    }, q_all("SELECT e.*, u.username, (SELECT COUNT(*) FROM custody c WHERE c.employee_id = e.id AND c.in_handover_id IS NULL) AS active_count
        FROM employees e LEFT JOIN users u ON u.employee_id = e.id ORDER BY e.code, e.name"));
    $out['positions'] = array_map(function ($p) use ($paths) {
        return ['dept' => $paths[(int)$p['dept_id']] ?? '', 'title' => $p['title'], 'is_manager' => $p['is_manager'] ? 'نعم' : 'لا', 'notes' => $p['notes'], 'created_at' => $p['created_at']];
    }, q_all('SELECT * FROM positions ORDER BY dept_id, id'));
    $files = function ($table, array $extra) {
        return array_map(function ($r) use ($extra) {
            $row = ['employee_code' => $r['employee_code'], 'employee_name' => $r['employee_name'], 'file_name' => $r['file_name'], 'uploaded_by' => $r['uploaded_by_name'], 'uploaded_at' => $r['uploaded_at']];
            foreach ($extra as $k) {
                $row[$k] = $r[$k];
            }
            return $row;
        }, q_all("SELECT x.*, e.code AS employee_code, e.name AS employee_name, u.name AS uploaded_by_name FROM $table x
            JOIN employees e ON e.id = x.employee_id LEFT JOIN users u ON u.id = x.uploaded_by ORDER BY e.code, x.id"));
    };
    $out['contracts'] = $files('employee_contracts', ['kind', 'start_date', 'end_date', 'notes']);
    $out['docs'] = $files('employee_docs', ['kind', 'title', 'expires_on']);
    return $out;
}

function hrx_plan(array $data, $mode)
{
    $P = new DxPlan($mode);
    $P->date1904 = !empty($data['date1904']);
    $P->ops = ['dept_new' => [], 'dept_upd' => [], 'emp_new' => [], 'emp_upd' => [], 'pos_new' => []];
    $upd = $mode === 'update';

    // ---------- الإدارات: المسار => ['id' => رقم أو null للجديدة]
    $depts = q_all('SELECT * FROM departments');
    $paths = hrx_dept_paths($depts);
    $byPath = $byName = [];
    foreach ($depts as $d) {
        $byPath[$paths[(int)$d['id']]] = $d;
        $byName[$d['name']][] = $paths[(int)$d['id']];
    }
    $known = array_fill_keys(array_keys($byPath), true);
    $C = dx_cols_by_key('departments');
    // الصفوف بالترتيب، واللي أبوها جديد في الملف ممكن تيجي قبله: بنعيد لحد ما مفيش جديد يتحل
    $pending = [];
    foreach ($data['sheets']['departments'] ?? [] as $r) {
        $v = [];
        $bad = false;
        foreach (['name', 'parent', 'sort'] as $k) {
            $v[$k] = $P->val('departments', $r, $C[$k]);
            $bad = $bad || $v[$k] === null;
        }
        if ($bad) {
            continue;
        }
        if ($v['name'] === '' || strpos($v['name'], '/') !== false) {
            $P->err('departments', $r['row'], 'name', $v['name'] === '' ? 'اسم الإدارة مطلوب' : 'اسم الإدارة لا يحتوي على «/»');
            continue;
        }
        $v['parent'] = hrx_norm_path($v['parent']);
        $pending[] = ['row' => $r['row'], 'v' => $v];
    }
    $seen = [];
    for ($guard = 0; $pending && $guard < 50; $guard++) {
        $left = [];
        foreach ($pending as $p) {
            if ($p['v']['parent'] !== '' && !isset($known[$p['v']['parent']])) {
                $left[] = $p;
                continue;
            }
            $v = $p['v'];
            $n = $p['row'];
            $path = ($v['parent'] !== '' ? $v['parent'] . HRX_PATH_SEP : '') . $v['name'];
            if (isset($seen[$path])) {
                $P->err('departments', $n, 'name', 'الإدارة «' . $path . '» متكررة في الملف (صف ' . $seen[$path] . ')');
                continue;
            }
            $seen[$path] = $n;
            $ex = $byPath[$path] ?? null;
            if (!$ex) {
                $P->ops['dept_new'][] = ['row' => $n, 'name' => $v['name'], 'parent' => $v['parent'], 'sort' => $v['sort'] === '' ? 0 : (int)$v['sort']];
                $known[$path] = true;
                $byName[$v['name']][] = $path;
                $P->counts['departments']['new']++;
                $P->rec('new', 'departments', $n, [$path, $v['name']]);
                continue;
            }
            if ($v['sort'] === '' || (int)$v['sort'] === (int)$ex['sort']) {
                $P->counts['departments']['same']++;
                continue;
            }
            $changes = [['col' => $C['sort']['title'], 'old' => (string)$ex['sort'], 'new' => (string)(int)$v['sort']]];
            if (!$upd) {
                $P->counts['departments']['ignored']++;
                $P->rec('ignored', 'departments', $n, [$path, $v['name']], $changes);
                continue;
            }
            $P->ops['dept_upd'][] = ['row' => $n, 'id' => (int)$ex['id'], 'set' => ['sort' => (int)$v['sort']]];
            $P->counts['departments']['update']++;
            $P->rec('updates', 'departments', $n, [$path, $v['name']], $changes);
        }
        if (count($left) === count($pending)) {
            foreach ($left as $p) {
                $P->err('departments', $p['row'], 'parent', 'الإدارة الأعلى «' . $p['v']['parent'] . '» غير موجودة في النظام ولا في الملف');
            }
            break;
        }
        $pending = $left;
    }
    // الإدارة من الملف: المسار الكامل، أو الاسم لو مش متكرر
    $resolve = function ($key, $n, $col, $txt) use ($P, $known, $byName) {
        $p = hrx_norm_path($txt);
        if (isset($known[$p])) {
            return $p;
        }
        $m = array_values(array_unique($byName[$p] ?? []));
        if (count($m) === 1) {
            return $m[0];
        }
        $P->err($key, $n, $col, count($m) > 1 ? 'يوجد أكثر من إدارة باسم «' . $p . '». اكتب المسار الكامل: ' . implode(' أو ', $m)
            : 'الإدارة «' . $p . '» غير موجودة في النظام ولا في ورقة «الإدارات»');
        return null;
    };

    // ---------- الموظفين
    $emps = q_all('SELECT * FROM employees');
    $byCode = $byNid = [];
    foreach ($emps as $e) {
        if ((string)$e['code'] !== '') {
            $byCode[$e['code']] = $e;
        }
        if ((string)$e['national_id'] !== '') {
            $byNid[$e['national_id']][] = $e;
        }
    }
    $C = dx_cols_by_key('employees');
    $seenCode = $seenNid = [];
    foreach ($data['sheets']['employees'] ?? [] as $r) {
        $n = $r['row'];
        $v = [];
        $bad = false;
        foreach (['code', 'name', 'national_id', 'dept', 'job_title', 'is_manager', 'hire_date', 'hr_status', 'branch', 'phone', 'email', 'notes'] as $k) {
            $v[$k] = $P->val('employees', $r, $C[$k]);
            $bad = $bad || $v[$k] === null;
        }
        if ($bad) {
            continue;
        }
        if ($v['code'] === '') {
            $P->err('employees', $n, 'code', 'كود الموظف مطلوب');
            continue;
        }
        if (isset($seenCode[$v['code']])) {
            $P->err('employees', $n, 'code', 'الكود «' . $v['code'] . '» متكرر في الملف (صف ' . $seenCode[$v['code']] . ')');
            continue;
        }
        $seenCode[$v['code']] = $n;
        if ($v['email'] !== '' && !filter_var($v['email'], FILTER_VALIDATE_EMAIL)) {
            $P->err('employees', $n, 'email', 'البريد الإلكتروني غير صحيح');
            continue;
        }
        if ($v['dept'] !== '' && ($v['dept'] = $resolve('employees', $n, 'dept', $v['dept'])) === null) {
            continue;
        }
        $ex = $byCode[$v['code']] ?? null;
        $label = [$v['code'], $v['name'] !== '' ? $v['name'] : ($ex['name'] ?? '')];
        if ($v['national_id'] !== '' && (!$ex || ($upd && $ex['national_id'] !== $v['national_id']))) {
            if (isset($seenNid[$v['national_id']])) {
                $P->err('employees', $n, 'national_id', 'الرقم القومي متكرر في الملف (صف ' . $seenNid[$v['national_id']] . ')');
                continue;
            }
            $seenNid[$v['national_id']] = $n;
            $other = array_filter($byNid[$v['national_id']] ?? [], function ($e) use ($ex) { return !$ex || (int)$e['id'] !== (int)$ex['id']; });
            if ($other) {
                $o = reset($other);
                $P->err('employees', $n, 'national_id', 'الرقم القومي مسجل بالفعل للموظف ' . $o['name'] . ($o['code'] ? ' (' . $o['code'] . ')' : ''));
                continue;
            }
        }
        $mgr = $v['is_manager'] === '' ? null : ($v['is_manager'] === 'نعم' ? 1 : 0);
        $deptAfter = $v['dept'] !== '' ? $v['dept'] : ($ex && $ex['dept_id'] ? ($paths[(int)$ex['dept_id']] ?? '') : '');
        if ($mgr && $deptAfter === '') {
            $P->err('employees', $n, 'is_manager', 'المدير يجب أن يكون مسكّنًا في إدارة');
            continue;
        }
        if (!$ex) {
            if ($v['name'] === '') {
                $P->err('employees', $n, 'name', 'اسم الموظف مطلوب');
                continue;
            }
            $status = $v['hr_status'] !== '' ? $v['hr_status'] : 'نشط';
            $P->ops['emp_new'][] = ['row' => $n, 'dept' => $v['dept'], 'data' => [
                'code' => $v['code'], 'name' => $v['name'], 'national_id' => $v['national_id'], 'job_title' => $v['job_title'], 'is_manager' => (int)$mgr,
                'hire_date' => $v['hire_date'] ?: null, 'hr_status' => $status, 'active' => $status === 'ترك العمل' ? 0 : 1,
                'branch' => $v['branch'], 'phone' => $v['phone'], 'email' => $v['email'], 'notes' => $v['notes']]];
            $P->counts['employees']['new']++;
            $P->rec('new', 'employees', $n, $label);
            continue;
        }
        $changes = $ignoredOnly = [];
        $set = [];
        foreach (['name', 'national_id', 'job_title', 'hire_date', 'branch', 'phone', 'email', 'notes'] as $k) {
            if ($v[$k] !== '' && (string)$v[$k] !== (string)$ex[$k]) {
                $changes[] = ['col' => $C[$k]['title'], 'old' => (string)$ex[$k], 'new' => $v[$k]];
                $set[$k] = $v[$k];
            }
        }
        $exPath = $ex['dept_id'] ? ($paths[(int)$ex['dept_id']] ?? '') : '';
        $deptSet = null;
        if ($v['dept'] !== '' && $v['dept'] !== $exPath) {
            $changes[] = ['col' => $C['dept']['title'], 'old' => $exPath, 'new' => $v['dept']];
            $deptSet = $v['dept'];
        }
        // تغيير الإدارة بيشيل «مدير» إلا لو الملف قال نعم (نفس التسكين من الشاشة)
        $mgrAfter = $mgr ?? ($deptSet !== null ? 0 : (int)$ex['is_manager']);
        if ($mgrAfter !== (int)$ex['is_manager']) {
            $changes[] = ['col' => $C['is_manager']['title'], 'old' => $ex['is_manager'] ? 'نعم' : 'لا', 'new' => $mgrAfter ? 'نعم' : 'لا'];
            $set['is_manager'] = $mgrAfter;
        }
        // الحالة مابتتغيرش من الملف لموظف موجود (إنهاء الخدمة ليه خطوات)
        if ($v['hr_status'] !== '' && $v['hr_status'] !== $ex['hr_status']) {
            $ignoredOnly[] = ['col' => $C['hr_status']['title'], 'old' => $ex['hr_status'], 'new' => $v['hr_status'] . ' (يتم من «إنهاء الخدمة»)'];
        }
        if ($ignoredOnly) {
            $P->counts['employees']['ignored']++;
            $P->rec('ignored', 'employees', $n, $label, $ignoredOnly);
        }
        if (!$changes) {
            if (!$ignoredOnly) {
                $P->counts['employees']['same']++;
            }
            continue;
        }
        if (!$upd) {
            if (!$ignoredOnly) {
                $P->counts['employees']['ignored']++;
            }
            $P->rec('ignored', 'employees', $n, $label, $changes);
            continue;
        }
        if (!(int)$ex['active']) {
            $P->err('employees', $n, 'code', 'الموظف ترك العمل، ولا تُعدَّل بياناته من الملف');
            continue;
        }
        $P->ops['emp_upd'][] = ['row' => $n, 'id' => (int)$ex['id'], 'set' => $set, 'dept' => $deptSet];
        $P->counts['employees']['update']++;
        $P->rec('updates', 'employees', $n, $label, $changes);
    }

    // ---------- الوظائف الشاغرة: إضافة فقط (نفس الإدارة والمسمى = موجودة)
    $have = [];
    foreach (q_all('SELECT dept_id, title FROM positions') as $p) {
        $have[($paths[(int)$p['dept_id']] ?? '') . '|' . $p['title']] = true;
    }
    $C = dx_cols_by_key('positions');
    foreach ($data['sheets']['positions'] ?? [] as $r) {
        $n = $r['row'];
        $v = [];
        $bad = false;
        foreach (['dept', 'title', 'is_manager', 'notes'] as $k) {
            $v[$k] = $P->val('positions', $r, $C[$k]);
            $bad = $bad || $v[$k] === null;
        }
        if ($bad) {
            continue;
        }
        if ($v['dept'] === '' || $v['title'] === '') {
            $P->err('positions', $n, $v['dept'] === '' ? 'dept' : 'title', $v['dept'] === '' ? 'الإدارة مطلوبة' : 'المسمى الوظيفي مطلوب');
            continue;
        }
        if (($v['dept'] = $resolve('positions', $n, 'dept', $v['dept'])) === null) {
            continue;
        }
        $k = $v['dept'] . '|' . $v['title'];
        if (isset($have[$k])) {
            $P->counts['positions']['same']++;
            continue;
        }
        $have[$k] = true;
        $P->ops['pos_new'][] = ['row' => $n, 'dept' => $v['dept'], 'title' => $v['title'], 'is_manager' => $v['is_manager'] === 'نعم' ? 1 : 0, 'notes' => $v['notes']];
        $P->counts['positions']['new']++;
        $P->rec('new', 'positions', $n, [$v['dept'], $v['title']]);
    }
    return $P;
}

function hrx_apply(DxPlan $P, $fileName)
{
    $note = ' — استيراد Excel';
    $idOf = array_flip(hrx_dept_paths(q_all('SELECT * FROM departments')));
    foreach ($P->ops['dept_new'] as $op) {
        $parent = $op['parent'] !== '' ? $idOf[$op['parent']] : null;
        $id = insert('departments', ['name' => $op['name'], 'parent_id' => $parent, 'color' => DEPT_COLORS[count($idOf) % count(DEPT_COLORS)], 'sort' => $op['sort'], 'created_at' => now()]);
        $idOf[($op['parent'] !== '' ? $op['parent'] . HRX_PATH_SEP : '') . $op['name']] = $id;
        log_activity('إضافة إدارة', 'department', $id, $op['name'] . $note);
    }
    foreach ($P->ops['dept_upd'] as $op) {
        update('departments', $op['id'], $op['set']);
    }
    foreach ($P->ops['emp_new'] as $op) {
        $row = $op['data'] + ['dept_id' => $op['dept'] !== '' ? $idOf[$op['dept']] : null, 'created_at' => now()];
        $id = insert('employees', $row);
        log_activity('إضافة موظف', 'employee', $id, $row['name'] . $note);
    }
    foreach ($P->ops['emp_upd'] as $op) {
        $set = $op['set'];
        if ($op['dept'] !== null) {
            $set['dept_id'] = $idOf[$op['dept']];
        }
        update('employees', $op['id'], $set);
        log_activity('تعديل موظف', 'employee', $op['id'], q_val('SELECT name FROM employees WHERE id = ?', [$op['id']]) . $note);
    }
    foreach ($P->ops['pos_new'] as $op) {
        $id = insert('positions', ['dept_id' => $idOf[$op['dept']], 'title' => $op['title'], 'is_manager' => $op['is_manager'], 'notes' => $op['notes'],
            'created_by' => current_user()['id'], 'created_at' => now()]);
        log_activity('إضافة وظيفة شاغرة', 'department', $idOf[$op['dept']], $op['title'] . $note);
    }
    hr_sync_department_names();
    return [];
}
