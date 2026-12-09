<?php
require __DIR__ . '/lib.php';
require __DIR__ . '/scans.php';
require __DIR__ . '/dataio.php';
require __DIR__ . '/hrio.php';
require __DIR__ . '/finio.php';
require __DIR__ . '/types.php';
require __DIR__ . '/portal.php';
require __DIR__ . '/hr.php';
require __DIR__ . '/purchase.php';

class ApiError extends Exception
{
}

function fail($msg, $code = 400)
{
    throw new ApiError($msg, $code);
}

function in($key, $default = null)
{
    global $INPUT;
    return $INPUT[$key] ?? $default;
}

function in_str($key, $max = 190)
{
    $v = trim((string)in($key, ''));
    return mb_substr($v, 0, $max);
}

function in_int($key)
{
    $v = in($key);
    return ($v === null || $v === '') ? null : (int)$v;
}

function in_date($key, $default = null)
{
    $v = trim((string)in($key, ''));
    if ($v === '') {
        return $default;
    }
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
        fail('صيغة التاريخ غير صحيحة');
    }
    return $v;
}

// لازم يكون عنده صلاحية واحدة على الأقل من دول
// صلاحيات بسيطة يقدر أي حد بيدير المستخدمين يدّيها حتى لو مش معاه
const BASIC_PERMS = ['pg_mycustody', 'maint_request', 'pg_req_mine', 'pr_add', 'ec_add', 'pr_attach', 'pr_cancel', 'pr_print'];

function need_any(array $perms)
{
    if (!current_user()) {
        fail(session_end_message(), 401);
    }
    if (!can_any($perms)) {
        fail('ليست لديك صلاحية لهذا الإجراء', 403);
    }
}

function need($perm)
{
    if (!current_user()) {
        fail(session_end_message(), 401);
    }
    if (!can($perm)) {
        fail('ليست لديك صلاحية لهذا الإجراء', 403);
    }
}

function like($s)
{
    return '%' . str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $s) . '%';
}

// فلتر نصي منفرد (من خانات الفلاتر): يدوّر بالقيمة في عمود أو أكتر
function like_filter(array &$where, array &$params, $key, array $cols)
{
    if (($s = in_str($key)) === '') {
        return;
    }
    $where[] = '(' . implode(' OR ', array_map(function ($c) {
        return "$c LIKE ? ESCAPE '!'";
    }, $cols)) . ')';
    foreach ($cols as $c) {
        $params[] = like($s);
    }
}

function csv_out($filename, array $headers, array $rows)
{
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    $out = fopen('php://output', 'w');
    fwrite($out, "\xEF\xBB\xBF");
    fputcsv($out, $headers);
    foreach ($rows as $r) {
        // الأرقام التعريفية (TID / MID / IMEI / رقم الخط...) تُكتب كنص في Excel حتى لا تضيع الأصفار في أولها
        fputcsv($out, array_map(function ($v) {
            if (is_string($v) && preg_match('/^(0\d+|\d{12,})$/', $v)) {
                return '="' . $v . '"';
            }
            // حماية من حقن المعادلات (CSV injection): خانة نصية بتبدأ بـ = + - @ مابتتنفذش كمعادلة في Excel
            if (is_string($v) && preg_match('/^[=+\-@\t\r]/', $v) && !preg_match('/^-?\d+(\.\d+)?$/', $v) && $v !== '-') {
                return "'" . $v;
            }
            return $v;
        }, array_values($r)));
    }
    fclose($out);
    exit;
}

// ---------------------------------------------------------------- employees

function employee_filters(&$params)
{
    $where = ['1=1'];
    if (($s = in_str('q')) !== '') {
        $where[] = "(e.name LIKE ? ESCAPE '!' OR e.code LIKE ? ESCAPE '!' OR e.national_id LIKE ? ESCAPE '!' OR e.phone LIKE ? ESCAPE '!')";
        array_push($params, like($s), like($s), like($s), like($s));
    }
    like_filter($where, $params, 'name', ['e.name']);
    like_filter($where, $params, 'code', ['e.code']);
    like_filter($where, $params, 'nid', ['e.national_id']);
    like_filter($where, $params, 'phone', ['e.phone']);
    if (($d = in_str('department')) !== '') {
        $where[] = 'e.department = ?';
        $params[] = $d;
    }
    if (in('assignable') === '1') {
        // اللي يقدر يستلم عهدة: متعيّن من الـ HR (له إدارة) وحالته نشط
        $where[] = "e.dept_id IS NOT NULL AND e.hr_status = 'نشط' AND e.active = 1";
    }
    $a = in('active', '1');
    if ($a === '1' || $a === '0') {
        $where[] = 'e.active = ?';
        $params[] = (int)$a;
    }
    return implode(' AND ', $where);
}

// المرتب والتأمينات وإجراءات الـ HR مابتطلعش في شاشات العهد (بتتشاف من نظام الـ HR بصلاحيتها)
function employee_public(array $e)
{
    unset($e['salary'], $e['social_ins'], $e['health_ins'], $e['hr_onboard'], $e['hr_offboard']);
    return $e;
}

function employees_query()
{
    $params = [];
    $where = employee_filters($params);
    return array_map('employee_public', q_all("SELECT e.*,
            (SELECT COUNT(*) FROM custody c WHERE c.employee_id = e.id AND c.in_handover_id IS NULL) AS active_count,
            (SELECT COALESCE(SUM(i.value), 0) FROM custody c JOIN items i ON i.id = c.item_id WHERE c.employee_id = e.id AND c.in_handover_id IS NULL) AS active_value
        FROM employees e WHERE $where ORDER BY e.name", $params));
}

// بيانات الموظفين بقت مسؤولية نظام الـ HR (التعيين والتسكين)
function save_employee()
{
    need('hr_place');
    app_lock('hr_employees');
    $id = in_int('id');
    if (!$id || !q_val('SELECT id FROM employees WHERE id = ?', [$id])) {
        fail('يُعيَّن الموظف الجديد من «تعيين موظف» في «HR»');
    }
    $row = [
        'code' => in_str('code', 64),
        'name' => in_str('name'),
        'national_id' => in_str('national_id', 32),
        'job_title' => in_str('job_title'),
        'branch' => in_str('branch'),
        'phone' => in_str('phone', 32),
        'email' => in_str('email'),
        'notes' => in_str('notes', 2000),
    ];
    // نشط/مش نشط بيتحدد من دورة الـ HR (التعيين وإخلاء الطرف)، فالفورم مابيبعتهاش
    if (in('active') !== null) {
        $row['active'] = in('active', 1) ? 1 : 0;
    }
    if ($row['name'] === '') {
        fail('اسم الموظف مطلوب');
    }
    // القسم من شجرة الإدارات في نظام الـ HR
    if (in('dept_id', '__keep') !== '__keep') {
        $dept = in_int('dept_id') ? q_one('SELECT id, name FROM departments WHERE id = ?', [in_int('dept_id')]) : null;
        if (in_int('dept_id') && !$dept) {
            fail('القسم غير موجود، حدّث الصفحة');
        }
        $row['dept_id'] = $dept ? (int)$dept['id'] : null;
        $row['department'] = $dept ? $dept['name'] : '';
        $old = $id ? q_one('SELECT dept_id FROM employees WHERE id = ?', [$id]) : null;
        if ($old && (int)$old['dept_id'] !== (int)$row['dept_id']) {
            $row['is_manager'] = 0;
        }
    }
    if ($row['code'] !== '' && q_val('SELECT id FROM employees WHERE code = ? AND id <> ?', [$row['code'], $id ?: 0])) {
        fail('كود الموظف مستخدم لموظف آخر');
    }
    if ($id && isset($row['active']) && !$row['active'] && q_val('SELECT COUNT(*) FROM custody WHERE employee_id = ? AND in_handover_id IS NULL', [$id])) {
        fail('لا يمكن إيقاف موظف لديه عهدة قائمة، نفّذ مرتجعًا للعهدة أولًا');
    }
    update('employees', $id, $row);
    log_activity('تعديل موظف', 'employee', $id, $row['name']);
    return ['id' => $id];
}

// ---------------------------------------------------------------- items

// فلاتر المواصفات (من إعدادات الأصناف): بتشتغل لما يكون النوع محدد (تبويب الصنف)
// sf_<key> للنص والقوايم والاختيار المتعدد، و sf_<key>__from / sf_<key>__to للأرقام والتواريخ
function spec_filter(array $rows)
{
    $def = asset_types()[in_str('type', 16)] ?? null;
    if (!$def || empty($def['filters'])) {
        return $rows;
    }
    $conds = [];
    foreach ($def['fields'] as $f) {
        if (!in_array($f['key'], $def['filters'], true)) {
            continue;
        }
        $kind = field_kind($f);
        $k = $f['key'];
        if ($kind === 'number' || $kind === 'date') {
            $from = in_str('sf_' . $k . '__from', 32);
            $to = in_str('sf_' . $k . '__to', 32);
            if ($from !== '' || $to !== '') {
                $conds[] = [$k, $kind, $from, $to];
            }
        } elseif (($q = in_str('sf_' . $k)) !== '') {
            $conds[] = [$k, $kind, $q, null];
        }
    }
    if (!$conds) {
        return $rows;
    }
    return array_values(array_filter($rows, function ($r) use ($conds) {
        foreach ($conds as [$k, $kind, $a, $b]) {
            $v = $r['specs'][$k] ?? '';
            if ($kind === 'checks') {
                if (!in_array($a, (array)$v, true)) {
                    return false;
                }
            } elseif ($kind === 'list') {
                if ((string)$v !== $a) {
                    return false;
                }
            } elseif ($kind === 'number' || $kind === 'date') {
                if ($v === '' || $v === null) {
                    return false;
                }
                $num = $kind === 'number';
                if ($a !== '' && ($num ? (float)$v < (float)$a : (string)$v < $a)) {
                    return false;
                }
                if ($b !== '' && ($num ? (float)$v > (float)$b : (string)$v > $b)) {
                    return false;
                }
            } elseif (mb_stripos((string)$v, $a) === false) {
                return false;
            }
        }
        return true;
    }));
}

// قراءة بيانات نظام الأصول (القوائم والتفاصيل اللي بتستخدمها صفحاته ونوافذه). النطاق: كل الأصول (assets_all) أو فريقه بس
const ASSETS_READ = ['pg_dashboard', 'pg_assets', 'maint_all', 'pg_data', 'handover', 'ret', 'transfer', 'item_add', 'item_edit'];
function need_view_team()
{
    need_any(ASSETS_READ);
}

function items_query()
{
    $params = [];
    $where = ['1=1'];
    if (($s = in_str('q')) !== '') {
        $where[] = "(i.name LIKE ? ESCAPE '!' OR i.code LIKE ? ESCAPE '!' OR i.serial_no LIKE ? ESCAPE '!' OR i.brand LIKE ? ESCAPE '!' OR i.model LIKE ? ESCAPE '!' OR i.specs LIKE ? ESCAPE '!')";
        array_push($params, like($s), like($s), like($s), like($s), like($s), like($s));
    }
    like_filter($where, $params, 'code', ['i.code']);
    like_filter($where, $params, 'item', ['i.name', 'i.brand', 'i.model', 'i.specs']);
    like_filter($where, $params, 'serial', ['i.serial_no']);
    like_filter($where, $params, 'holder', ['e.name', 'e.code']);
    like_filter($where, $params, 'doc', ['ho.doc_no', 'hi.doc_no']);
    if (($d = in_str('department')) !== '') {
        $where[] = 'e.department = ?';
        $params[] = $d;
    }
    // توقيع سند التسليم (للأصول اللي مع موظفين بس)
    if ($w = ack_filter_sql(in('ack', ''), 'ho')) {
        $where[] = 'c.id IS NOT NULL AND ' . $w;
    }
    // تاريخ الحالة (اللي ظاهر تحت الحالة في الجدول)
    if ($from = in_date('from')) {
        $where[] = 'substr(i.status_at, 1, 10) >= ?';
        $params[] = $from;
    }
    if ($to = in_date('to')) {
        $where[] = 'substr(i.status_at, 1, 10) <= ?';
        $params[] = $to;
    }
    // القيمة من / إلى
    if (($vf = in_str('val_from', 20)) !== '' && is_numeric($vf)) {
        $where[] = 'i.value >= ?';
        $params[] = (float)$vf;
    }
    if (($vt = in_str('val_to', 20)) !== '' && is_numeric($vt)) {
        $where[] = 'i.value <= ?';
        $params[] = (float)$vt;
    }
    // المدير: الأصول اللي مع فريقه بس (هو ومن تحته)
    if (($team = team_employee_ids()) !== null) {
        $where[] = $team ? 'c.employee_id IN (' . implode(',', $team) . ')' : '1=0';
    }
    if (($loc = in_str('location')) !== '') {
        $where[] = 'i.location = ?';
        $params[] = $loc;
    }
    if (isset(asset_types()[$t = in_str('type', 16)])) {
        $where[] = 'i.type = ?';
        $params[] = $t;
    }
    // أي صنف بيتضاف هو أصل للمؤسسة: kind=org = اللي مش متسلّم لحد (المخزن / هالك / مفقودة)،
    // و kind=custody = اللي في عهدة موظف (جاري التوقيع / في الخدمة / جاري الصيانة)
    if (($kind = in_str('kind', 8)) === 'org' || $kind === 'custody') {
        $where[] = 'i.status ' . ($kind === 'org' ? 'NOT ' : '') . "IN ('" . implode("', '", ASSIGNED_STATUSES) . "')";
    }
    if (($st = in_str('status')) !== '') {
        $where[] = 'i.status = ?';
        $params[] = $st;
    }
    if (($cond = in_str('condition', 32)) !== '') {
        $where[] = 'i.item_condition = ?';
        $params[] = $cond;
    }
    $where = implode(' AND ', $where);
    $rows = array_map(function ($r) {
        return array_merge($r, life_info($r));
    }, decorate_items(q_all("SELECT i.*, e.id AS holder_id, e.name AS holder_name, e.code AS holder_code, e.department AS holder_department, c.assigned_at,
            c.id AS custody_id, c.condition_out, c.out_handover_id, c.in_handover_id, c.return_status,
            ho.doc_no AS out_doc_no, ho.ack_at AS out_ack_at, ho.paper_signed_on AS out_paper_on, hi.doc_no AS in_doc_no,
            CASE WHEN c.in_handover_id IS NOT NULL THEN 1 ELSE 0 END AS pending_return
        FROM items i
        LEFT JOIN custody c ON c.item_id = i.id AND (c.in_handover_id IS NULL OR " . pending_return_sql() . ")
        LEFT JOIN employees e ON e.id = c.employee_id
        LEFT JOIN handovers ho ON ho.id = c.out_handover_id
        LEFT JOIN handovers hi ON hi.id = c.in_handover_id
        WHERE $where ORDER BY i.id DESC", $params)));
    $rows = spec_filter($rows);
    // فلتر العمر الافتراضي: alert = قرب يخلص أو خلص، soon، expired، none = من غير عمر افتراضي
    $life = in_str('life', 16);
    if ($life !== '') {
        $rows = array_values(array_filter($rows, function ($r) use ($life) {
            return $life === 'alert' ? $r['life_alert'] : ($life === 'none' ? $r['life_state'] === 'none' : $r['life_state'] === $life && $r['life_alert']);
        }));
    }
    return $rows;
}

// يقرأ حقول نوع الصنف من الطلب ويتحقق منها حسب types.json
function read_type_fields($type)
{
    $def = asset_types()[$type];
    $input = (array)in('specs', []);
    $cols = ['brand' => '', 'model' => '', 'serial_no' => ''];
    $specs = [];
    foreach ($def['fields'] as $f) {
        $k = $f['key'];
        $input_type = $f['input'] ?? 'text';
        if ($input_type === 'checks') {
            $v = array_values(array_intersect($f['options'], array_map('strval', (array)($input[$k] ?? []))));
            if ($v) {
                $specs[$k] = $v;
            }
            continue;
        }
        if ($input_type === 'item_ref') {
            // ربط بصنف آخر من نوع محدد (مثل شريحة ماكينة POS)، يُحفظ في عمود مستقل
            $refId = (int)($input[$k] ?? 0);
            if ($refId && q_val('SELECT type FROM items WHERE id = ?', [$refId]) !== $f['ref_type']) {
                fail($f['label'] . ': اختر ' . type_label($f['ref_type']) . ' موجودة في النظام');
            }
            if (!$refId && !empty($f['required'])) {
                fail($f['label'] . ' مطلوب');
            }
            $cols[$f['column']] = $refId ?: null;
            continue;
        }
        [$v, $err] = type_field_check($f, $input[$k] ?? '');
        if ($err !== null) {
            fail($err);
        }
        if ($v === '') {
            continue;
        }
        if (array_key_exists($k, $cols)) {
            $cols[$k] = $v;
        } else {
            $specs[$k] = $v;
        }
    }
    return [$cols, $specs, item_name($type, $cols, $specs)];
}

function save_item()
{
    $id = in_int('id');
    need($id ? 'item_edit' : 'item_add');
    lock_row('items', $id);
    $old = $id ? q_one('SELECT * FROM items WHERE id = ?', [$id]) : null;
    if ($id && !$old) {
        fail('الصنف غير موجود', 404);
    }
    // نوع الصنف لا يتغير بعد إضافته
    $type = $old ? $old['type'] : in_str('type', 16);
    if (!isset(asset_types()[$type])) {
        fail('اختر نوع الصنف');
    }
    if (!$old && !isset(active_types()[$type])) {
        fail('نوع «' . type_label($type) . '» متوقف حاليًا، ولا يمكن إضافة أصناف جديدة منه');
    }
    [$cols, $specs, $name] = read_type_fields($type);
    $value = in('value');
    $row = array_merge($cols, [
        'code' => in_str('code', 64),
        'type' => $type,
        'name' => $name,
        'specs' => $specs ? json_encode($specs, JSON_UNESCAPED_UNICODE) : null,
        'purchase_date' => in_date('purchase_date'),
        'value' => ($value === null || $value === '') ? null : round((float)$value, 2),
        'item_condition' => in_str('item_condition', 32) ?: 'جيد',
        'location' => in_str('location'),
        'useful_life_months' => (function () {
            // العمر الافتراضي: فاضي = العمر المعتاد للنوع
            $m = in_int('useful_life_months');
            if ($m !== null && ($m < 1 || $m > 600)) {
                fail('العمر الافتراضي من شهر إلى 50 سنة');
            }
            return $m ?: null;
        })(),
        'notes' => in_str('notes', 2000),
    ]);
    if (!in_array($row['item_condition'], ITEM_CONDITIONS, true)) {
        fail('حالة الصنف غير صحيحة');
    }
    // حالة العهدة: "في الخدمة" و"جاري الصيانة" بيتغيروا من التسليم والمرتجع والصيانة بس.
    // المفقودة مالهاش أي إجراء غير إن مدير النظام يرجعها للمخزن (items.restore)
    if ($old && $old['status'] === ST_LOST) {
        fail('هذا الصنف مفقود، ولا يمكن تعديله. يجب أن يعيده مدير النظام إلى المخزن أولًا');
    }
    $status = in_str('status', 32);
    if ($old && in_array($old['status'], ASSIGNED_STATUSES, true)) {
        $status = $old['status'];
    } elseif (!in_array($status, MANUAL_STATUSES, true) && !($old && $status === $old['status'])) {
        $status = $old ? $old['status'] : ST_STORE;
    }
    $row['status'] = $status;
    if ($row['code'] !== '' && q_val('SELECT id FROM items WHERE code = ? AND id <> ?', [$row['code'], $id ?: 0])) {
        fail('كود الأصل مستخدم لصنف آخر');
    }
    $keyLabel = '';
    foreach (asset_types()[$type]['fields'] as $f) {
        if ($f['key'] === 'serial_no') {
            $keyLabel = $f['label'];
        }
    }
    if ($row['serial_no'] !== '' && ($dup = q_val('SELECT code FROM items WHERE serial_no = ? AND id <> ?', [$row['serial_no'], $id ?: 0]))) {
        fail($keyLabel . ' مسجل بالفعل للصنف ' . $dup);
    }
    if (!empty($row['linked_sim_id']) && ($dup = q_val('SELECT code FROM items WHERE linked_sim_id = ? AND id <> ?', [$row['linked_sim_id'], $id ?: 0]))) {
        fail('هذه الشريحة مرتبطة بالفعل بالجهاز ' . $dup . '، ولا يمكن ربطها بأكثر من جهاز');
    }
    tx_begin();
    try {
        if ($id) {
            if ($row['code'] === '') {
                $row['code'] = $old['code'];
            }
            update('items', $id, $row);
            log_activity('تعديل صنف', 'item', $id, $row['code'] . ' ' . $row['name']);
        } else {
            $auto = $row['code'] === '';
            if ($auto) {
                $row['code'] = 'TMP-' . bin2hex(random_bytes(6));
            }
            $row['created_at'] = now();
            $id = insert('items', $row);
            if ($auto) {
                $row['code'] = asset_types()[$type]['prefix'] . '-' . str_pad((string)$id, 5, '0', STR_PAD_LEFT);
                update('items', $id, ['code' => $row['code']]);
            }
            log_activity('إضافة صنف', 'item', $id, $row['code'] . ' ' . $row['name']);
        }
    } catch (PDOException $e) {
        // الفهرس الفريد على linked_sim_id (لو حُفظ ربط نفس الشريحة من مكانين في نفس اللحظة)
        if ((string)$e->getCode() === '23000' && !empty($row['linked_sim_id'])) {
            fail('هذه الشريحة مرتبطة بالفعل بجهاز آخر، ولا يمكن ربطها بأكثر من جهاز');
        }
        throw $e;
    }
    tx_commit();
    return ['id' => $id, 'code' => $row['code']];
}

// ---------------------------------------------------------------- custody

function custody_query()
{
    $params = [];
    $where = ['1=1'];
    $state = in('state', 'active');
    // "مع الموظف دلوقتي" بتشمل المرتجع اللي لسه مستني توقيع إقراره
    if ($state === 'active') {
        $where[] = '(c.in_handover_id IS NULL OR ' . pending_return_sql() . ')';
    } elseif ($state === 'returned') {
        $where[] = '(c.in_handover_id IS NOT NULL AND NOT ' . pending_return_sql() . ')';
    }
    if ($e = in_int('employee_id')) {
        $where[] = 'c.employee_id = ?';
        $params[] = $e;
    }
    if (($d = in_str('department')) !== '') {
        $where[] = 'e.department = ?';
        $params[] = $d;
    }
    if (isset(asset_types()[$t = in_str('type', 16)])) {
        $where[] = 'i.type = ?';
        $params[] = $t;
    }
    if ($w = ack_filter_sql(in('ack', ''), 'ho')) {
        $where[] = $w;
    }
    if (($s = in_str('q')) !== '') {
        $where[] = "(i.name LIKE ? ESCAPE '!' OR i.code LIKE ? ESCAPE '!' OR i.serial_no LIKE ? ESCAPE '!' OR i.specs LIKE ? ESCAPE '!' OR e.name LIKE ? ESCAPE '!' OR e.code LIKE ? ESCAPE '!' OR ho.doc_no LIKE ? ESCAPE '!')";
        array_push($params, like($s), like($s), like($s), like($s), like($s), like($s), like($s));
    }
    like_filter($where, $params, 'emp', ['e.name', 'e.code']);
    like_filter($where, $params, 'code', ['i.code']);
    like_filter($where, $params, 'item', ['i.name', 'i.brand', 'i.model', 'i.specs']);
    like_filter($where, $params, 'serial', ['i.serial_no']);
    like_filter($where, $params, 'doc', ['ho.doc_no', 'hi.doc_no']);
    if ($from = in_date('from')) {
        $where[] = 'c.assigned_at >= ?';
        $params[] = $from;
    }
    if ($to = in_date('to')) {
        $where[] = 'c.assigned_at <= ?';
        $params[] = $to;
    }
    $where = implode(' AND ', $where);
    if (in_array($s = in_str('item_status', 32), ITEM_STATUSES, true)) {
        $where .= ' AND i.status = ?';
        $params[] = $s;
    }
    return spec_filter(decorate_items(q_all("SELECT c.*, i.code, i.type, i.name AS item_name, i.status AS item_status, CASE WHEN " . pending_return_sql() . " THEN 1 ELSE 0 END AS pending_return, i.serial_no, i.brand, i.model, i.value, i.specs, i.linked_sim_id,
            e.name AS employee_name, e.code AS employee_code, e.department,
            ho.doc_no AS out_doc_no, ho.ack_at AS out_ack_at, ho.paper_signed_on AS out_paper_on,
            hi.doc_no AS in_doc_no, hi.ack_at AS in_ack_at, hi.paper_signed_on AS in_paper_on
        FROM custody c
        JOIN items i ON i.id = c.item_id
        JOIN employees e ON e.id = c.employee_id
        JOIN handovers ho ON ho.id = c.out_handover_id
        LEFT JOIN handovers hi ON hi.id = c.in_handover_id
        WHERE $where ORDER BY c.id DESC", $params)));
}

function create_handover($type, $employeeId, $date, $notes)
{
    $id = insert('handovers', [
        'type' => $type,
        'employee_id' => $employeeId,
        'doc_date' => $date,
        'notes' => $notes,
        'created_by' => current_user()['id'],
        'created_at' => now(),
        'token' => bin2hex(random_bytes(20)),
    ]);
    update('handovers', $id, ['doc_no' => doc_no($type, $id, $date)]);
    return $id;
}

function do_assign($employeeId, array $lines, $date, $notes)
{
    lock_row('employees', $employeeId);
    $emp = q_one('SELECT * FROM employees WHERE id = ?', [$employeeId]);
    if (!$emp) {
        fail('اختر الموظف');
    }
    if (!$emp['active']) {
        fail('هذا الموظف موقوف');
    }
    if (($emp['hr_status'] ?? '') === 'إخلاء طرف') {
        fail('هذا الموظف في إخلاء طرف، ولا يمكنه استلام عهدة جديدة');
    }
    if (empty($emp['dept_id']) || ($emp['hr_status'] ?? '') !== 'نشط') {
        fail('هذا الموظف لم يُعيَّن بعد من «HR»، ولا يمكنه استلام عهدة قبل التعيين');
    }
    if (!$lines) {
        fail('اختر صنفًا واحدًا على الأقل');
    }
    $hid = create_handover('out', $employeeId, $date, $notes);
    $seen = [];
    foreach ($lines as $line) {
        $itemId = (int)($line['item_id'] ?? 0);
        if (isset($seen[$itemId])) {
            continue;
        }
        $seen[$itemId] = true;
        // قفل الصنف: لو اتنين بيسلّموه في نفس اللحظة، التاني بيستنى ويلاقيه اتسلّم
        lock_row('items', $itemId);
        $item = q_one('SELECT * FROM items WHERE id = ?', [$itemId]);
        if (!$item) {
            fail('صنف غير موجود');
        }
        if ($item['status'] !== ST_STORE) {
            fail("الصنف {$item['code']} - {$item['name']} حالته ({$item['status']}) ولا يمكن تسليمه. يُسلَّم ما في المخزن فقط");
        }
        $cond = (string)($line['condition'] ?? $item['item_condition']);
        if (!in_array($cond, ITEM_CONDITIONS, true)) {
            $cond = $item['item_condition'];
        }
        insert('custody', [
            'item_id' => $itemId,
            'employee_id' => $employeeId,
            'out_handover_id' => $hid,
            'assigned_at' => $date,
            'condition_out' => $cond,
            'notes_out' => mb_substr(trim((string)($line['notes'] ?? '')), 0, 500),
        ]);
        // بيفضل "جاري التوقيع" لحد ما الإقرار الموقّع يترفع على السند
        update('items', $itemId, ['status' => ST_SIGN, 'item_condition' => $cond]);
    }
    log_activity('تسليم عهدة', 'handover', $hid, $emp['name'] . ' - ' . count($seen) . ' صنف');
    return $hid;
}

// $transfer: نقل لموظف تاني، والصنف بيروح على طول لسند تسليم جديد (جاري التوقيع عند الموظف الجديد)
function do_return(array $lines, $date, $notes, $transfer = false)
{
    if (!$lines) {
        fail('اختر صنفًا واحدًا على الأقل');
    }
    $employeeId = null;
    $rows = [];
    foreach ($lines as $line) {
        lock_row('custody', (int)($line['custody_id'] ?? 0));
        $c = q_one('SELECT * FROM custody WHERE id = ?', [(int)($line['custody_id'] ?? 0)]);
        if (!$c || $c['in_handover_id']) {
            fail('أحد الأصناف مرتجع بالفعل، حدّث الصفحة');
        }
        if ($employeeId !== null && $employeeId !== (int)$c['employee_id']) {
            fail('سند المرتجع يجب أن يكون لموظف واحد');
        }
        if ($date < $c['assigned_at']) {
            fail('تاريخ المرتجع قبل تاريخ التسليم');
        }
        lock_row('items', $c['item_id']);
        $it = q_one('SELECT code, name, status FROM items WHERE id = ?', [$c['item_id']]);
        if ($it['status'] === ST_MAINT) {
            fail("الجهاز {$it['code']} - {$it['name']} قيد الصيانة حاليًا. انتظر حتى يضغط قسم الـ IT «تم إنهاء الصيانة»");
        }
        $employeeId = (int)$c['employee_id'];
        $rows[] = [$c, $line, $it];
    }
    $hid = create_handover('in', $employeeId, $date, $notes);
    foreach ($rows as [$c, $line, $it]) {
        $cond = (string)($line['condition'] ?? 'جيد');
        if (!in_array($cond, ITEM_CONDITIONS, true)) {
            $cond = 'جيد';
        }
        $status = (string)($line['status'] ?? ST_STORE);
        if (!in_array($status, MANUAL_STATUSES, true)) {
            $status = ST_STORE;
        }
        // المرتجع بيعدّي على "جاري التوقيع" لحد ما إقرار المرتجع الموقّع يترفع، وبعدها الصنف بياخد الحالة اللي اتختارت.
        // إلا لو الموظف لسه ماوقّعش على الاستلام أصلًا (إلغاء تسليم)، أو نقل لموظف تاني
        $pending = !$transfer && $it['status'] !== ST_SIGN;
        update('custody', $c['id'], [
            'in_handover_id' => $hid,
            'returned_at' => $date,
            'condition_in' => $cond,
            'notes_in' => mb_substr(trim((string)($line['notes'] ?? '')), 0, 500),
            'return_status' => $pending ? $status : null,
        ]);
        update('items', $c['item_id'], ['status' => $transfer ? ST_STORE : ($pending ? ST_SIGN : $status), 'item_condition' => $cond]);
        // طلبات الصيانة اللي لسه ماتبدأتش على الجهاز ده بتتقفل، لأنه رجع من الموظف
        q("UPDATE maintenance_requests SET status = 'rejected', response = ?, closed_at = ?, updated_at = ? WHERE custody_id = ? AND status = 'new'",
            ['أُرجع الجهاز من الموظف قبل بدء الصيانة', now(), now(), $c['id']]);
    }
    $emp = q_val('SELECT name FROM employees WHERE id = ?', [$employeeId]);
    log_activity('مرتجع عهدة', 'handover', $hid, $emp . ' - ' . count($rows) . ' صنف');
    return [$hid, $employeeId];
}

function handovers_query()
{
    $params = [];
    $where = ['1=1'];
    if (in_array(in('type'), ['out', 'in'], true)) {
        $where[] = 'h.type = ?';
        $params[] = in('type');
    }
    if ($w = ack_filter_sql(in('ack', ''), 'h')) {
        $where[] = $w;
    }
    if ($e = in_int('employee_id')) {
        $where[] = 'h.employee_id = ?';
        $params[] = $e;
    }
    if (($s = in_str('q')) !== '') {
        $where[] = "(h.doc_no LIKE ? ESCAPE '!' OR e.name LIKE ? ESCAPE '!')";
        array_push($params, like($s), like($s));
    }
    like_filter($where, $params, 'doc', ['h.doc_no']);
    like_filter($where, $params, 'emp', ['e.name', 'e.code']);
    if ($from = in_date('from')) {
        $where[] = 'h.doc_date >= ?';
        $params[] = $from;
    }
    if ($to = in_date('to')) {
        $where[] = 'h.doc_date <= ?';
        $params[] = $to;
    }
    $where = implode(' AND ', $where);
    return q_all("SELECT h.id, h.doc_no, h.type, h.doc_date, h.notes, h.ack_at, h.ack_name, h.created_at, h.paper_scan_id, h.paper_signed_on,
            e.name AS employee_name, e.department, u.name AS created_by_name, s.uploaded_at AS paper_uploaded_at, su.name AS paper_by_name,
            (SELECT COUNT(*) FROM custody c WHERE c.out_handover_id = h.id OR c.in_handover_id = h.id) AS items_count
        FROM handovers h JOIN employees e ON e.id = h.employee_id LEFT JOIN users u ON u.id = h.created_by
        LEFT JOIN handover_scans s ON s.id = h.paper_scan_id LEFT JOIN users su ON su.id = s.uploaded_by
        WHERE $where ORDER BY h.id DESC LIMIT 1000", $params);
}

function handover_view($id)
{
    $h = q_one('SELECT h.*, e.name AS employee_name, e.code AS employee_code, e.department, e.job_title, e.phone, u.name AS created_by_name
        FROM handovers h JOIN employees e ON e.id = h.employee_id LEFT JOIN users u ON u.id = h.created_by WHERE h.id = ?', [$id]);
    if (!$h) {
        fail('السند غير موجود', 404);
    }
    $h['items'] = handover_items($id, $h['type']);
    unset($h['ack_signature'], $h['token']);
    $h['scans'] = handover_scans_view($id);
    return $h;
}

// ---------------------------------------------------------------- استيراد وتصدير Excel

function dx_need_lib()
{
    if (!xlsx_available()) {
        fail('إضافات PHP المطلوبة لملفات Excel (zip و xml) غير مثبتة على الخادم', 500);
    }
}

function dx_send_xlsx($path, $filename)
{
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    header('Content-Length: ' . filesize($path));
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    readfile($path);
    @unlink($path);
    exit;
}

// ملفات الاستيراد المرفوعة وتقاريرها بتتمسح بعد 30 يوم
function dx_cleanup()
{
    foreach (glob(dx_imports_dir() . '/*') ?: [] as $f) {
        if (is_file($f) && filemtime($f) < time() - 30 * 86400) {
            @unlink($f);
        }
    }
}

function dx_base($token)
{
    if (!preg_match('/^[a-f0-9]{32}$/', (string)$token)) {
        fail('ملف الاستيراد غير موجود', 404);
    }
    return dx_imports_dir() . '/' . $token;
}

// بيانات عملية الاستيراد: لصاحبها أو لمدير النظام بس
function dx_meta_load($token)
{
    $base = dx_base($token);
    $meta = is_file($base . '.json') ? json_decode((string)file_get_contents($base . '.json'), true) : null;
    if (!$meta || ($meta['sys'] ?? 'assets') !== dx_sys() || ((int)$meta['user_id'] !== (int)current_user()['id'] && !(dx_perm('update') && can(dx_perm('update'))))) {
        fail('ملف الاستيراد غير موجود أو انتهت صلاحيته. ارفع الملف مرة أخرى', 404);
    }
    return $meta;
}

function dx_meta_save(array $meta)
{
    $f = dx_base($meta['token']) . '.json';
    file_put_contents($f, json_encode($meta, JSON_UNESCAPED_UNICODE), LOCK_EX);
    @chmod($f, 0600);
}

function dx_preview_file($path, $mode)
{
    $data = dx_read($path);
    $P = dx_plan($data, $mode);
    $P->errors = array_merge($data['errors'], $P->errors);
    $P->warnings = array_merge($data['warnings'], $P->warnings);
    return [$P, dx_summary($P)];
}

function dx_counts_text(array $summary)
{
    $parts = [];
    foreach ($summary['sheets'] as $s) {
        if ($s['new'] || $s['update']) {
            $parts[] = $s['name'] . ': ' . $s['new'] . ' جديد' . ($s['update'] ? '، ' . $s['update'] . ' تعديل' : '');
        }
    }
    return $parts ? implode(' — ', $parts) : 'لا جديد';
}

function dx_import_preview()
{
    need(dx_perm('import'));
    dx_need_lib();
    // المشتريات مافيهاش تحديث بالجملة (dx_perm = null): الاستيراد فيها إضافة فقط
    $mode = in('mode') === 'update' && dx_perm('update') ? 'update' : 'add';
    if ($mode === 'update') {
        // تحديث السجلات الموجودة بالجملة
        need(dx_perm('update'));
    }
    $f = $_FILES['file'] ?? null;
    if (!$f || is_array($f['name'])) {
        fail('اختر ملف Excel');
    }
    if (in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) || $f['size'] > DX_MAX_FILE_MB * 1048576) {
        fail('حجم الملف أكبر من ' . DX_MAX_FILE_MB . ' م.ب');
    }
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
        fail('تعذر رفع الملف، حاول مرة أخرى');
    }
    $name = mb_substr(basename(str_replace('\\', '/', (string)$f['name'])), 0, 150);
    if (!preg_match('/\.xlsx$/i', $name)) {
        fail('يجب أن يكون الملف Excel بصيغة xlsx. إذا كان لديك ملف xls أو csv، فافتحه في Excel واحفظه بصيغة xlsx');
    }
    dx_cleanup();
    $token = bin2hex(random_bytes(16));
    $base = dx_base($token);
    if (!move_uploaded_file($f['tmp_name'], $base . '.xlsx')) {
        fail('تعذر حفظ الملف على الخادم', 500);
    }
    @chmod($base . '.xlsx', 0600);
    try {
        [$P, $summary] = dx_preview_file($base . '.xlsx', $mode);
    } catch (DxError $e) {
        @unlink($base . '.xlsx');
        log_activity('استيراد Excel مرفوض', 'data', null, DX_SYSTEMS[dx_sys()]['label'] . ' — ' . $name . ' — ' . $e->getMessage());
        fail($e->getMessage());
    }
    $u = current_user();
    dx_meta_save([
        'token' => $token, 'sys' => dx_sys(), 'user_id' => (int)$u['id'], 'user_name' => $u['name'], 'file_name' => $name, 'size' => (int)$f['size'],
        'sha256' => hash_file('sha256', $base . '.xlsx'), 'mode' => $mode, 'created_at' => now(), 'status' => 'preview',
        'fingerprint' => dx_fingerprint($P), 'summary' => $summary, 'errors_all' => $P->errors,
    ]);
    if ($P->errors) {
        log_activity('استيراد Excel مرفوض', 'data', null, DX_SYSTEMS[dx_sys()]['label'] . ' — ' . $name . ' — ' . count($P->errors) . ' خطأ، ولم يُحفظ أي شيء');
    }
    return ['token' => $token, 'file_name' => $name, 'summary' => $summary];
}

function dx_import_commit()
{
    need(dx_perm('import'));
    dx_need_lib();
    $meta = dx_meta_load(in_str('token', 64));
    $base = dx_base($meta['token']);
    if ($meta['mode'] === 'update') {
        need(dx_perm('update'));
    }
    // علشان الضغط مرتين أو من تابين مايستوردش الملف مرتين
    $lock = fopen($base . '.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
        fail('هذا الاستيراد قيد التنفيذ بالفعل', 409);
    }
    $meta = dx_meta_load($meta['token']);
    if ($meta['status'] === 'done') {
        fail('استُورد هذا الملف بالفعل', 409);
    }
    if (!is_file($base . '.xlsx') || hash_file('sha256', $base . '.xlsx') !== $meta['sha256']) {
        fail('ملف الاستيراد غير موجود على الخادم. ارفعه مرة أخرى', 409);
    }
    tx_begin();
    // قفل الكتابة قبل إعادة التحقق: استيرادين في نفس اللحظة مايعدّوش نفس الفحص
    q("UPDATE meta SET v = v WHERE k = 'schema_version'");
    try {
        [$P, $summary] = dx_preview_file($base . '.xlsx', $meta['mode']);
    } catch (DxError $e) {
        fail($e->getMessage(), 409);
    }
    if ($P->errors) {
        fail('ظهرت أخطاء في الملف مع البيانات الحالية في النظام. أعد المعاينة', 409);
    }
    if (dx_fingerprint($P) !== $meta['fingerprint']) {
        fail('تغيّرت البيانات في النظام منذ المعاينة. أعد المعاينة قبل التأكيد', 409);
    }
    if (!$summary['can_commit']) {
        fail('لا توجد سجلات جديدة أو تعديلات للاستيراد', 409);
    }
    try {
        $result = dx_apply($P, $meta['file_name']);
        log_activity('استيراد بيانات Excel', 'data', null, DX_SYSTEMS[dx_sys()]['label'] . ' — ' . $meta['file_name'] . ' — ' . ($meta['mode'] === 'update' ? 'إضافة وتحديث' : 'إضافة فقط') . ' — ' .
            dx_counts_text($summary) . ($result['handovers'] ? ' — سندات: ' . implode('، ', $result['handovers']) : ''));
        tx_commit();
    } catch (Throwable $e) {
        if (tx_active()) {
            tx_rollback();
        }
        $msg = $e instanceof ApiError ? $e->getMessage() : 'حدث خطأ غير متوقع في الخادم';
        if (!$e instanceof ApiError) {
            error_log('[custody] import ' . $e);
        }
        $meta['status'] = 'failed';
        $meta['fail_msg'] = $msg;
        dx_meta_save($meta);
        log_activity('استيراد Excel فشل', 'data', null, DX_SYSTEMS[dx_sys()]['label'] . ' — ' . $meta['file_name'] . ' — ' . $msg . ' — لم يُحفظ أي شيء');
        fail('فشل الاستيراد ولم يُحفظ أي شيء: ' . $msg, 409);
    }
    $meta['status'] = 'done';
    $meta['done_at'] = now();
    $meta['summary'] = $summary;
    $meta['result'] = $result;
    dx_meta_save($meta);
    return ['token' => $meta['token'], 'summary' => $summary, 'result' => $result];
}

// ---------------------------------------------------------------- dispatcher

function handle($action)
{
    switch ($action) {
        // ---------- auth
        case 'auth.me':
            $u = current_user();
            $imp = $u ? impersonator() : null;
            return [
                'user' => $u,
                'impersonator' => $imp ? ['id' => (int)$imp['id'], 'name' => $imp['name']] : null,
                'csrf' => $_SESSION['csrf'],
                'session' => session_info(),
                // تثبيت جديد من غير أي مستخدم: أول مدير بيتعمل من الخادم
                'setup_needed' => !$u && !(int)q_val('SELECT COUNT(*) FROM users'),
                'mfa_pending' => !$u && !empty($_SESSION['mfa_uid']),
                'mfa_required' => $u ? mfa_required_for($u['perms']) : false,
                'password_min' => max(8, (int)cfg('password_min_length')),
                'app_name' => cfg('app_name'),
                'org_name' => cfg('org_name'),
                'statuses' => ITEM_STATUSES,
                'manual_statuses' => MANUAL_STATUSES,
                'conditions' => ITEM_CONDITIONS,
                'roles' => ROLES,
                'role_desc' => ROLE_DESC,
                'perms' => perms_available(),
                'hr_money' => hr_money(),
                'sections' => SECTIONS,
                'maint_statuses' => MAINT_STATUSES,
                'basic_perms' => BASIC_PERMS,
                'pr_statuses' => PR_STATUSES,
                'pr_kinds' => PR_KINDS,
                'fin_lists' => fin_lists(),
                'fin_list_labels' => array_map(function ($d) { return $d['label']; }, FIN_LISTS),
                'fin' => fin_me(),
                'today' => today(),
                'life_warn_months' => (int)cfg('life_warn_months'),
                'types' => asset_types(),
                'active_types' => array_keys(active_types()),
                'used_types' => array_keys(used_types()),
                'scan_limits' => ['file_mb' => cfg('scan_max_file_mb'), 'total_mb' => cfg('scan_max_total_mb'), 'files' => cfg('scan_max_files')],
            ];

        // حالة الجلسة لطلبات الخلفية: لا تُعتبر نشاطًا ولا تمدد المهلة
        case 'auth.session':
            $u = current_user();
            $imp = $u ? impersonator() : null;
            return [
                'user' => $u ? ['id' => (int)$u['id'], 'role' => $u['role'], 'perms' => $u['perms']] : null,
                'impersonator' => $imp ? (int)$imp['id'] : null,
                'csrf' => $_SESSION['csrf'],
                'session' => session_info(),
            ];

        case 'auth.login':
            $username = in_str('username', 64);
            if ($msg = login_throttle_message($username)) {
                login_record_failure($username, 'محظور مؤقتًا');
                fail($msg, 429);
            }
            $pw = (string)in('password', '');
            $u = q_one('SELECT * FROM users WHERE username = ? AND active = 1', [$username]);
            // نفس وقت التحقق لو المستخدم مش موجود، علشان ماينفعش تعرف أسماء المستخدمين من سرعة الرد
            $okPw = $u ? password_verify($pw, $u['password_hash']) : password_verify($pw, '$2y$10$usesomesillystringfore7hnbRJHxXVLeakoG8K30oukPsA.ztMG');
            if (!$u || !$okPw) {
                login_record_failure($username, $u ? 'كلمة مرور خاطئة' : 'مستخدم غير موجود أو موقوف');
                fail('اسم المستخدم أو كلمة المرور غير صحيحة', 401);
            }
            // ترقية التشفير القديم لـ Argon2id عند أول دخول ناجح
            if (password_needs_rehash($u['password_hash'], password_algo())) {
                update('users', $u['id'], ['password_hash' => password_make($pw)]);
            }
            if ((int)$u['totp_enabled']) {
                // الخطوة التانية: رمز تطبيق التحقق. الجلسة لسه مش داخلة
                session_regenerate_id(true);
                $_SESSION['mfa_uid'] = (int)$u['id'];
                $_SESSION['mfa_at'] = time();
                $_SESSION['csrf'] = bin2hex(random_bytes(16));
                return ['ok' => true, 'mfa' => true];
            }
            complete_login($u);
            return ['ok' => true];

        case 'auth.mfa':
            $uid = (int)($_SESSION['mfa_uid'] ?? 0);
            if (!$uid || time() - (int)($_SESSION['mfa_at'] ?? 0) > 300) {
                unset($_SESSION['mfa_uid'], $_SESSION['mfa_at']);
                fail('انتهت مهلة إدخال الرمز. سجّل الدخول مرة أخرى', 401);
            }
            $u = q_one('SELECT * FROM users WHERE id = ? AND active = 1', [$uid]);
            if (!$u || ($msg = login_throttle_message($u['username']))) {
                fail($msg ?? 'انتهت الجلسة، سجّل الدخول مرة أخرى', $u ? 429 : 401);
            }
            if (!totp_verify_user($u, in_str('code', 16))) {
                login_record_failure($u['username'], 'رمز تحقق خاطئ');
                fail('رمز التحقق غير صحيح');
            }
            complete_login($u);
            return ['ok' => true];

        // ---------- التحقق بخطوتين لحسابك
        case 'auth.mfa_setup':
            need('login');
            if (!empty($_SESSION['imp_admin'])) {
                fail('لا يمكن إعداد التحقق بخطوتين أثناء الدخول باسم مستخدم آخر', 403);
            }
            if (!app_key_bytes()) {
                fail('التحقق بخطوتين غير مُعد على الخادم (مفتاح التطبيق غير موجود). تواصل مع مدير النظام', 500);
            }
            $secret = base32_encode(random_bytes(20));
            $_SESSION['mfa_new'] = $secret;
            $me = current_user();
            $label = rawurlencode(cfg('app_name') . ':' . $me['username']);
            return ['secret' => $secret, 'uri' => 'otpauth://totp/' . $label . '?secret=' . $secret . '&issuer=' . rawurlencode(cfg('app_name')) . '&digits=6&period=30'];

        case 'auth.mfa_enable':
            need('login');
            if (!empty($_SESSION['imp_admin']) || empty($_SESSION['mfa_new'])) {
                fail('ابدأ إعداد التحقق بخطوتين من جديد', 409);
            }
            $u = q_one('SELECT * FROM users WHERE id = ?', [current_user()['id']]);
            if (!password_verify((string)in('password', ''), $u['password_hash'])) {
                fail('كلمة المرور الحالية غير صحيحة');
            }
            $step = totp_check($_SESSION['mfa_new'], in_str('code', 16));
            if ($step === null) {
                fail('رمز التحقق غير صحيح. تأكد من ضبط الوقت على الموبايل');
            }
            update('users', $u['id'], ['totp_secret' => secret_seal($_SESSION['mfa_new']), 'totp_enabled' => 1, 'totp_last' => $step]);
            unset($_SESSION['mfa_new']);
            log_activity('تفعيل التحقق بخطوتين', 'user', $u['id']);
            return ['ok' => true];

        case 'auth.mfa_disable':
            need('login');
            if (!empty($_SESSION['imp_admin'])) {
                fail('غير مسموح أثناء الدخول باسم مستخدم آخر', 403);
            }
            $u = q_one('SELECT * FROM users WHERE id = ?', [current_user()['id']]);
            if (mfa_required_for(user_perms($u))) {
                fail('التحقق بخطوتين إلزامي لحسابك بسبب صلاحياته');
            }
            if (!password_verify((string)in('password', ''), $u['password_hash']) || !totp_verify_user($u, in_str('code', 16))) {
                fail('كلمة المرور أو رمز التحقق غير صحيح');
            }
            update('users', $u['id'], ['totp_secret' => null, 'totp_enabled' => 0, 'totp_last' => 0]);
            log_activity('إلغاء التحقق بخطوتين', 'user', $u['id']);
            return ['ok' => true];

        case 'auth.logout':
            // الخروج ينهي الجلسة بالكامل، ومعها هوية المدير الأصلية
            if (!empty($_SESSION['imp_admin']) && !empty($_SESSION['uid'])) {
                log_impersonation_end((int)$_SESSION['imp_admin'], (int)$_SESSION['uid'], $_SESSION['imp_started'] ?? '', 'تسجيل خروج');
            }
            end_session('logout');
            return ['ok' => true];

        // ---------- الدخول كمستخدم (لصاحب صلاحية «الدخول باسم مستخدم آخر»)
        case 'auth.impersonate':
            need('user_impersonate');
            if (!empty($_SESSION['imp_admin'])) {
                fail('أنت تستخدم النظام باسم مستخدم آخر بالفعل. عُد لحساب المدير أولًا', 409);
            }
            $admin = current_user();
            $target = q_one('SELECT id, username, name, role, perms, active FROM users WHERE id = ?', [in_int('id')]);
            if (!$target) {
                fail('المستخدم غير موجود', 404);
            }
            if ((int)$target['id'] === (int)$admin['id']) {
                fail('لا يمكنك الدخول بحسابك أنت');
            }
            if (!(int)$target['active']) {
                fail('هذا المستخدم موقوف');
            }
            guard_user($target);
            log_activity('بدء الدخول كمستخدم', 'user', $target['id'], $target['name'] . ' (' . $target['username'] . ')');
            session_regenerate_id(true);
            $_SESSION['imp_admin'] = (int)$admin['id'];
            $_SESSION['imp_started'] = now();
            $_SESSION['uid'] = (int)$target['id'];
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            $_SESSION['regen_at'] = time();
            current_user(true);
            return ['ok' => true];

        case 'auth.stop_impersonation':
            if (empty($_SESSION['imp_admin']) || empty($_SESSION['uid'])) {
                fail('لا توجد جلسة دخول كمستخدم', 409);
            }
            $admin = impersonator();
            if (!$admin) {
                fail('انتهت الجلسة، سجّل الدخول مرة أخرى', 401);
            }
            log_impersonation_end((int)$admin['id'], (int)$_SESSION['uid'], $_SESSION['imp_started'] ?? '', 'العودة لحساب المدير');
            session_regenerate_id(true);
            unset($_SESSION['imp_admin'], $_SESSION['imp_started']);
            $_SESSION['uid'] = (int)$admin['id'];
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            $_SESSION['regen_at'] = time();
            current_user(true);
            return ['ok' => true];

        case 'auth.change_password':
            // أي مستخدم داخل (حتى لو صلاحياته الإعدادات بس أو "عهدتي" بس)
            need('login');
            if (!empty($_SESSION['imp_admin'])) {
                fail('لا يمكن تغيير كلمة مرور المستخدم أثناء الدخول باسمه', 403);
            }
            $u = q_one('SELECT * FROM users WHERE id = ?', [current_user()['id']]);
            if (!password_verify((string)in('old_password', ''), $u['password_hash'])) {
                fail('كلمة المرور الحالية غير صحيحة');
            }
            $new = (string)in('new_password', '');
            if ($err = password_policy_error($new, $u['username'])) {
                fail($err);
            }
            if (password_verify($new, $u['password_hash'])) {
                fail('اختر كلمة مرور مختلفة عن الحالية');
            }
            update('users', $u['id'], ['password_hash' => password_make($new), 'must_change' => 0, 'password_changed_at' => now()]);
            // إنهاء أي جلسة تانية مفتوحة بالحساب، والجلسة الحالية تكمّل بمعرّف جديد
            revoke_user_sessions($u['id']);
            session_regenerate_id(true);
            $_SESSION['sess_ver'] = (int)q_val('SELECT sess_ver FROM users WHERE id = ?', [$u['id']]);
            log_activity('تغيير كلمة المرور', 'user', $u['id']);
            return ['ok' => true];

        // ---------- dashboard
        case 'dashboard':
            need('pg_dashboard');
            $byStatus = [];
            foreach (q_all('SELECT status, COUNT(*) AS n FROM items GROUP BY status') as $r) {
                $byStatus[$r['status']] = (int)$r['n'];
            }
            return [
                'items_total' => array_sum($byStatus),
                'by_status' => $byStatus,
                // قيمة كل الأصول الموجودة (مع الموظفين أو في المخزن أو الصيانة)، من غير الهالك والمفقود
                'assets_value' => (float)q_val('SELECT COALESCE(SUM(value),0) FROM items WHERE status NOT IN (?, ?)', [ST_SCRAP, ST_LOST]),
                'life' => (function () {
                    $n = ['soon' => 0, 'expired' => 0];
                    foreach (q_all('SELECT id, type, purchase_date, created_at, value, status, useful_life_months FROM items') as $r) {
                        $l = life_info($r);
                        if ($l['life_alert']) {
                            $n[$l['life_state']]++;
                        }
                    }
                    return $n;
                })(),
                'maint_new' => (int)q_val("SELECT COUNT(*) FROM maintenance_requests WHERE status = 'new'"),
                'maint_open' => (int)q_val("SELECT COUNT(*) FROM maintenance_requests WHERE status IN ('new', 'in_progress')"),
                // كل نوع: كام صنف داخل العمر الافتراضي وكام خارجه، من غير الهالك والمفقود
                'by_life' => (function () {
                    $t = [];
                    foreach (q_all('SELECT id, type, purchase_date, created_at, value, status, useful_life_months FROM items WHERE status NOT IN (?, ?)', [ST_SCRAP, ST_LOST]) as $r) {
                        $l = life_info($r);
                        $k = $l['life_state'] === 'expired' ? 'expired' : ($l['life_state'] === 'none' ? 'none' : 'within');
                        $t[$r['type']] = $t[$r['type']] ?? ['type' => $r['type'], 'name' => type_label($r['type']), 'within' => 0, 'expired' => 0, 'none' => 0];
                        $t[$r['type']][$k]++;
                    }
                    usort($t, function ($a, $b) { return $b['expired'] - $a['expired'] ?: ($b['within'] + $b['expired']) - ($a['within'] + $a['expired']); });
                    return $t;
                })(),
                'pending_ack' => (int)q_val("SELECT COUNT(*) FROM handovers h WHERE h.type = 'out' AND " . ack_filter_sql('pending', 'h')),
                // كل نوع: العدد في كل حالة (في الخدمة، في المخزن، جاري التوقيع، جاري الصيانة، هالك ومفقود)
                'by_type' => array_map(function ($r) {
                    return ['type' => $r['type'], 'name' => type_label($r['type']), 'total' => (int)$r['total'], 'service' => (int)$r['service'], 'store' => (int)$r['store'],
                        'sign' => (int)$r['sign'], 'maint' => (int)$r['maint'], 'out' => (int)$r['out_n'],
                        'assigned' => (int)$r['service'] + (int)$r['maint'], 'available' => (int)$r['store']];
                }, q_all("SELECT type, COUNT(*) AS total,
                        SUM(CASE WHEN status = '" . ST_SERVICE . "' THEN 1 ELSE 0 END) AS service,
                        SUM(CASE WHEN status = '" . ST_STORE . "' THEN 1 ELSE 0 END) AS store,
                        SUM(CASE WHEN status = '" . ST_SIGN . "' THEN 1 ELSE 0 END) AS sign,
                        SUM(CASE WHEN status = '" . ST_MAINT . "' THEN 1 ELSE 0 END) AS maint,
                        SUM(CASE WHEN status IN ('" . ST_SCRAP . "', '" . ST_LOST . "') THEN 1 ELSE 0 END) AS out_n
                    FROM items GROUP BY type ORDER BY total DESC")),
                'by_department' => q_all("SELECT COALESCE(NULLIF(e.department, ''), 'بدون قسم') AS name, COUNT(*) AS n, COALESCE(SUM(i.value),0) AS value
                    FROM custody c JOIN employees e ON e.id = c.employee_id JOIN items i ON i.id = c.item_id
                    WHERE c.in_handover_id IS NULL GROUP BY e.department ORDER BY n DESC"),
            ];

        // ---------- lookups
        case 'lookups':
            need_view_team();
            return [
                'departments' => array_column(q_all("SELECT DISTINCT department FROM employees WHERE department IS NOT NULL AND department <> '' ORDER BY department"), 'department'),
                'branches' => array_column(q_all("SELECT DISTINCT branch FROM employees WHERE branch IS NOT NULL AND branch <> '' ORDER BY branch"), 'branch'),
                'locations' => array_column(q_all("SELECT DISTINCT location FROM items WHERE location IS NOT NULL AND location <> '' ORDER BY location"), 'location'),
                // شجرة الإدارات من نظام الـ HR (لاختيار قسم الموظف)
                'dept_tree' => array_map(function ($d) {
                    return ['id' => (int)$d['id'], 'name' => $d['name'], 'parent_id' => $d['parent_id'] !== null ? (int)$d['parent_id'] : null];
                }, q_all('SELECT id, name, parent_id FROM departments ORDER BY sort, id')),
            ];

        // ---------- employees
        case 'employees.list':
            need_any(array_merge(ASSETS_READ, ['pg_hrorg']));
            return employees_query();

        case 'employees.get':
            need_view_team();
            $id = in_int('id');
            need_team_employee($id);
            $e = q_one('SELECT * FROM employees WHERE id = ?', [$id]);
            if (!$e) {
                fail('الموظف غير موجود', 404);
            }
            $e = employee_public($e);
            return [
                'employee' => $e,
                'custody' => decorate_items(q_all("SELECT c.*, i.code, i.type, i.name AS item_name, i.brand, i.model, i.serial_no, i.value, i.specs, i.status AS item_status,
                        ho.doc_no AS out_doc_no, ho.ack_at AS out_ack_at, ho.paper_signed_on AS out_paper_on, hi.doc_no AS in_doc_no
                    FROM custody c JOIN items i ON i.id = c.item_id
                    JOIN handovers ho ON ho.id = c.out_handover_id LEFT JOIN handovers hi ON hi.id = c.in_handover_id
                    WHERE c.employee_id = ? ORDER BY (c.in_handover_id IS NULL) DESC, c.id DESC", [$id])),
                'handovers' => q_all('SELECT id, doc_no, type, doc_date, ack_at, paper_signed_on FROM handovers WHERE employee_id = ? ORDER BY id DESC', [$id]),
                // حساب دخول الموظف لبوابة "عهدتي" لو موجود
                'account' => q_one('SELECT id, username, active FROM users WHERE employee_id = ?', [$id]),
                'open_requests' => (int)q_val("SELECT COUNT(*) FROM maintenance_requests WHERE employee_id = ? AND status IN ('new', 'in_progress')", [$id]),
            ];

        case 'employees.save':
            return save_employee();

        case 'employees.delete':
            need('hr_place');
            $id = in_int('id');
            lock_row('employees', $id);
            if (q_val('SELECT COUNT(*) FROM handovers WHERE employee_id = ?', [$id])) {
                fail('لا يمكن حذف موظف له سجل عهد، يمكنك إيقافه بدلًا من ذلك');
            }
            // أي سجل HR أو طلبات مرتبطة بالموظف بيمنع الحذف (نفس قيود قاعدة البيانات، وعلى SQLite كمان)
            foreach (['employee_contracts' => 'عقود', 'employee_docs' => 'مستندات', 'employee_evaluations' => 'تقييمات', 'employee_incentives' => 'حوافز',
                'maintenance_requests' => 'طلبات صيانة', 'purchase_requests' => 'طلبات مشتريات أو مصروفات'] as $t => $label) {
                if (q_val("SELECT COUNT(*) FROM $t WHERE employee_id = ?", [$id])) {
                    fail('لا يمكن حذف موظف له ' . $label . ' مسجّلة، يمكنك إيقافه بدلًا من ذلك');
                }
            }
            $name = q_val('SELECT name FROM employees WHERE id = ?', [$id]);
            q('UPDATE users SET employee_id = NULL WHERE employee_id = ?', [$id]);
            q('UPDATE employees SET team_lead_id = NULL WHERE team_lead_id = ?', [$id]);
            q('DELETE FROM employees WHERE id = ?', [$id]);
            log_activity('حذف موظف', 'employee', $id, $name);
            return ['ok' => true];

        // ---------- items
        case 'items.list':
            need_view_team();
            return items_query();

        case 'items.get':
            // تفاصيل الأصل تُفتح من أي مكان يظهر فيه، بحدود ما يراه المستخدم:
            // - نظام الأصول: كل الأصول (أو أصول فريقه للمدير)
            // - غير ذلك: الأصل الذي في عهدة موظف ضمن نطاقه في الـ HR، أو في عهدته هو، أو جهاز طلب صيانة يراه في «الطلبات»
            need('login');
            $id = in_int('id');
            $item = q_one('SELECT * FROM items WHERE id = ?', [$id]);
            if (!$item) {
                fail('الصنف غير موجود', 404);
            }
            $holder = (int)q_val('SELECT c.employee_id FROM custody c JOIN items it ON it.id = c.item_id WHERE c.item_id = ? AND (c.in_handover_id IS NULL OR ' . pending_return_sql('c', 'it') . ') ORDER BY c.id DESC LIMIT 1', [$id]);
            $full = can_any(ASSETS_READ);
            if ($full) {
                $scope = team_employee_ids();
            } else {
                $me = current_user();
                $scope = can('pg_hrorg') ? team_employee_ids('hr') : ($me['employee_id'] ? [(int)$me['employee_id']] : []);
                if ($scope !== null && !in_array($holder, $scope, true)) {
                    $scope = maint_item_scope(in_int('maint'), $id);
                }
            }
            // صنف بلا عهدة (المخزن) لا يظهر إلا في نظام الأصول
            if ((!$full && !$holder) || ($scope !== null && (!$holder || !in_array($holder, $scope, true)))) {
                fail('ليست لديك صلاحية لهذا الإجراء', 403);
            }
            return [
                'item' => array_merge(decorate_item($item), life_info($item)),
                // للشريحة: الجهاز المرتبطة به
                'linked_by' => q_one('SELECT id, code, name, type FROM items WHERE linked_sim_id = ?', [$id]),
                // سجل التداول: الموظفون الذين في نطاقه فقط، وفتح السندات لنظام الأصول
                'history' => array_values(array_filter(q_all('SELECT c.*, e.name AS employee_name, e.department, ho.doc_no AS out_doc_no, hi.doc_no AS in_doc_no
                    FROM custody c JOIN employees e ON e.id = c.employee_id JOIN handovers ho ON ho.id = c.out_handover_id
                    LEFT JOIN handovers hi ON hi.id = c.in_handover_id WHERE c.item_id = ? ORDER BY c.id DESC', [$id]), function ($c) use ($scope, $full) {
                    return $full || $scope === null || in_array((int)$c['employee_id'], $scope, true);
                })),
                'can_docs' => $full,
            ];

        case 'items.save':
            return save_item();

        // الأصناف المتاحة للربط في حقل item_ref (مثل الشرائح لماكينات POS)، مع الجهاز المرتبطة به حاليًا
        case 'items.ref_options':
            need_view_team();
            $refType = in_str('type', 16);
            if (!isset(asset_types()[$refType])) {
                fail('نوع غير صحيح');
            }
            return q_all('SELECT s.id, s.code, s.serial_no, s.brand, s.status, d.id AS linked_id, d.code AS linked_code
                FROM items s LEFT JOIN items d ON d.linked_sim_id = s.id WHERE s.type = ? ORDER BY s.code', [$refType]);

        case 'items.status_counts':
            // عدد الأصناف في كل حالة عهدة (مسار العهدة في صفحة العهد)
            need_view_team();
            $n = array_fill_keys(ITEM_STATUSES, 0);
            if (team_employee_ids() !== null) {
                // المدير: أصول فريقه بس
                foreach (items_query() as $r) {
                    $n[$r['status']]++;
                }
                return $n;
            }
            foreach (q_all('SELECT status, COUNT(*) AS n FROM items GROUP BY status') as $r) {
                $n[$r['status']] = (int)$r['n'];
            }
            return $n;

        // تغيير حالة صنف مش مع موظف من صفحة الأصول: المخزن ↔ هالك / مفقودة
        // (التسليم والمرتجع بيتعملوا بسند، والمفقودة بيرجّعها مدير النظام بس)
        case 'items.set_status':
            need('item_status');
            $id = in_int('id');
            $to = in_str('status', 32);
            lock_row('items', $id);
            $it = q_one('SELECT id, code, name, status FROM items WHERE id = ?', [$id]);
            if (!$it) {
                fail('الصنف غير موجود', 404);
            }
            if (!in_array($it['status'], MANUAL_STATUSES, true)) {
                fail('هذا الصنف مع موظف: غيّر حالته بسند مرتجع');
            }
            if (!in_array($to, MANUAL_STATUSES, true) || $to === $it['status']) {
                fail('الحالة غير صحيحة');
            }
            if ($it['status'] === ST_LOST && !can('item_restore')) {
                fail('ليست لديك صلاحية إرجاع المفقود للمخزن');
            }
            $note = in_str('notes', 500);
            update('items', $id, ['status' => $to]);
            log_activity('تغيير حالة صنف', 'item', $id, $it['code'] . ' ' . $it['name'] . ': ' . $it['status'] . ' ← ' . $to . ($note !== '' ? ' — ' . $note : ''));
            return ['ok' => true];

        case 'items.restore':
            // إرجاع صنف مفقود للمخزن
            need('item_restore');
            $id = in_int('id');
            lock_row('items', $id);
            $it = q_one('SELECT code, name, status FROM items WHERE id = ?', [$id]);
            if (!$it || $it['status'] !== ST_LOST) {
                fail('هذا الصنف ليس مفقودًا، حدّث الصفحة');
            }
            update('items', $id, ['status' => ST_STORE]);
            log_activity('إرجاع صنف مفقود للمخزن', 'item', $id, $it['code'] . ' ' . $it['name'] . (in_str('notes', 500) !== '' ? ' — ' . in_str('notes', 500) : ''));
            return ['ok' => true];

        case 'items.delete':
            need('item_delete');
            $id = in_int('id');
            lock_row('items', $id);
            if (q_val('SELECT COUNT(*) FROM custody WHERE item_id = ?', [$id])) {
                fail('لا يمكن حذف صنف له سجل تسليم، يمكنك تغيير حالته إلى هالك');
            }
            if (q_val('SELECT status FROM items WHERE id = ?', [$id]) === ST_LOST) {
                fail('هذا الصنف مفقود، ولا يُتاح عليه أي إجراء سوى أن يعيده مدير النظام إلى المخزن');
            }
            if ($dev = q_val('SELECT code FROM items WHERE linked_sim_id = ?', [$id])) {
                fail('هذه الشريحة مرتبطة بالجهاز ' . $dev . '، ألغِ الربط من بيانات الجهاز أولًا');
            }
            $code = q_val('SELECT code FROM items WHERE id = ?', [$id]);
            q('DELETE FROM items WHERE id = ?', [$id]);
            log_activity('حذف صنف', 'item', $id, $code);
            return ['ok' => true];

        // ---------- custody operations
        case 'custody.list':
            need_view_team();
            return custody_query();

        case 'custody.assign':
            need('handover');
            tx_begin();
            $hid = do_assign(in_int('employee_id'), (array)in('lines', []), in_date('date', today()), in_str('notes', 1000));
            tx_commit();
            return handover_view($hid);

        case 'custody.return':
            need('ret');
            tx_begin();
            [$hid] = do_return((array)in('lines', []), in_date('date', today()), in_str('notes', 1000));
            tx_commit();
            return handover_view($hid);

        case 'custody.transfer':
            need('transfer');
            $to = in_int('to_employee_id');
            $date = in_date('date', today());
            $notes = in_str('notes', 1000);
            $lines = (array)in('lines', []);
            tx_begin();
            [$rid, $fromId] = do_return($lines, $date, trim('نقل عهدة. ' . $notes), true);
            if ($to === $fromId) {
                fail('لا يمكن النقل لنفس الموظف');
            }
            $assign = [];
            foreach ($lines as $line) {
                $itemId = q_val('SELECT item_id FROM custody WHERE id = ?', [(int)$line['custody_id']]);
                $assign[] = ['item_id' => $itemId, 'condition' => $line['condition'] ?? null, 'notes' => $line['notes'] ?? ''];
            }
            $aid = do_assign($to, $assign, $date, trim('نقل عهدة. ' . $notes));
            tx_commit();
            return ['return' => handover_view($rid), 'assign' => handover_view($aid)];

        // ---------- handovers
        case 'handovers.list':
            need_view_team();
            return handovers_query();

        // ---------- الإقرار الورقي الموقّع (Scan)
        case 'handovers.paper_upload':
            need('ack_upload');
            return save_paper_scan();

        case 'handovers.scan_file':
            need_view_team();
            send_scan_file();
            break;

        // رقم يتغير مع أي تعديل في البيانات، علشان الصفحات المفتوحة تتحدث لوحدها (طلب خلفية خفيف)
        case 'sync.version':
            need('login');
            return ['v' => implode('-', [
                (int)q_val('SELECT COALESCE(MAX(id), 0) FROM activity_log'),
                (int)q_val('SELECT COALESCE(MAX(id), 0) FROM handover_scans'),
                (int)q_val('SELECT COUNT(ack_at) FROM handovers'),
            ])];

        case 'handovers.get':
            need_view_team();
            $hv = handover_view(in_int('id'));
            need_team_employee($hv['employee_id']);
            return $hv;

        // ---------- users
        case 'users.list':
            need('pg_users');
            return array_map(function ($u) {
                $u['perms'] = user_perms($u);
                $u['titles'] = array_values(array_map('intval', json_decode((string)$u['titles'], true) ?: []));
                return $u;
            }, q_all('SELECT u.id, u.username, u.name, u.email, u.role, u.perms, u.titles, u.employee_id, e.name AS employee_name, e.code AS employee_code, u.active, u.must_change, u.totp_enabled, u.last_login, u.created_at
                FROM users u LEFT JOIN employees e ON e.id = u.employee_id ORDER BY u.id'));

        // ---------- الوظائف: قالب صلاحيات بيتعلّم على المستخدم فيحط صلاحياته
        case 'titles.list':
            need_any(['pg_titles', 'pg_users']);
            $counts = [];
            foreach (q_all('SELECT titles FROM users') as $u) {
                foreach (json_decode((string)$u['titles'], true) ?: [] as $t) {
                    $counts[(int)$t] = ($counts[(int)$t] ?? 0) + 1;
                }
            }
            return array_map(function ($t) use ($counts) {
                return ['id' => (int)$t['id'], 'name' => $t['name'], 'perms' => array_values(array_intersect(array_keys(perms_available()), json_decode((string)$t['perms'], true) ?: [])),
                    'users_count' => $counts[(int)$t['id']] ?? 0];
            }, q_all('SELECT * FROM job_titles ORDER BY sort, id'));

        case 'titles.save':
            need('title_save');
            $id = in_int('id');
            $name = trim(mb_substr((string)in('name', ''), 0, 100));
            if (mb_strlen($name) < 2) {
                fail('اكتب اسم الوظيفة');
            }
            if (q_val('SELECT id FROM job_titles WHERE name = ? AND id <> ?', [$name, $id ?: 0])) {
                fail('توجد وظيفة بالاسم نفسه');
            }
            $perms = array_values(array_diff(array_intersect(array_keys(perms_available()), array_map('strval', (array)in('perms', []))), ['buy']));
            if (!$perms) {
                fail('اختر صلاحية واحدة على الأقل للوظيفة');
            }
            $me = current_user();
            if ($extra = array_diff($perms, $me['perms'], BASIC_PERMS)) {
                fail('لا يمكنك منح الوظيفة صلاحية ليست لديك: ' . implode('، ', array_map(function ($p) { return PERMS[$p]['label']; }, $extra)));
            }
            if ($id) {
                if (!q_val('SELECT id FROM job_titles WHERE id = ?', [$id])) {
                    fail('الوظيفة غير موجودة', 404);
                }
                update('job_titles', $id, ['name' => $name, 'perms' => json_encode($perms)]);
            } else {
                $id = insert('job_titles', ['name' => $name, 'perms' => json_encode($perms), 'sort' => (int)q_val('SELECT COALESCE(MAX(sort), 0) + 10 FROM job_titles'), 'created_at' => now()]);
            }
            $applied = 0;
            if ($id && in('apply')) {
                // تطبيق صلاحيات الوظائف على المستخدمين اللي واخدينها: صلاحياتهم = مجموع صلاحيات وظائفهم
                $titlePerms = [];
                foreach (q_all('SELECT id, perms FROM job_titles') as $t) {
                    $titlePerms[(int)$t['id']] = json_decode((string)$t['perms'], true) ?: [];
                }
                foreach (q_all("SELECT id, role, titles, employee_id FROM users WHERE role = 'user'") as $u) {
                    $ts = array_map('intval', json_decode((string)$u['titles'], true) ?: []);
                    if (!in_array($id, $ts, true) || (int)$u['id'] === (int)$me['id']) {
                        continue;
                    }
                    $up = [];
                    foreach ($ts as $t) {
                        $up = array_merge($up, $titlePerms[$t] ?? []);
                    }
                    $up = array_values(array_unique($up));
                    if (!$u['employee_id']) {
                        $up = array_values(array_diff($up, ['pg_mycustody', 'maint_request']));
                    }
                    update('users', $u['id'], ['perms' => json_encode($up)]);
                    $applied++;
                }
            }
            log_activity('حفظ وظيفة', 'title', $id, $name . ' — ' . count($perms) . ' صلاحية' . ($applied ? ' — طُبّقت على ' . $applied . ' مستخدم' : ''));
            return ['id' => $id, 'applied' => $applied];

        case 'titles.delete':
            need('title_save');
            $t = q_one('SELECT * FROM job_titles WHERE id = ?', [in_int('id')]);
            if (!$t) {
                fail('الوظيفة غير موجودة', 404);
            }
            foreach (q_all('SELECT id, titles FROM users') as $u) {
                $ts = array_map('intval', json_decode((string)$u['titles'], true) ?: []);
                if (in_array((int)$t['id'], $ts, true)) {
                    update('users', $u['id'], ['titles' => json_encode(array_values(array_diff($ts, [(int)$t['id']])))]);
                }
            }
            q('DELETE FROM job_titles WHERE id = ?', [$t['id']]);
            log_activity('حذف وظيفة', 'title', $t['id'], $t['name'] . ' (صلاحيات المستخدمين كما هي)');
            return ['ok' => true];

        case 'users.set_active':
            need('user_active');
            $u = q_one('SELECT * FROM users WHERE id = ?', [in_int('id')]);
            if (!$u) {
                fail('المستخدم غير موجود', 404);
            }
            if ((int)$u['id'] === (int)current_user()['id']) {
                fail('لا يمكنك إيقاف حسابك');
            }
            guard_user($u);
            update('users', $u['id'], ['active' => in('active') ? 1 : 0]);
            if (!in('active')) {
                revoke_user_sessions($u['id']);
            }
            log_activity(in('active') ? 'تفعيل مستخدم' : 'إيقاف مستخدم', 'user', $u['id'], $u['username']);
            return ['ok' => true];

        // حذف مستخدم: للحسابات اللي ماشتغلتش على السيستم بس، وغير كده بيتوقف
        case 'users.delete':
            need('user_delete');
            $u = q_one('SELECT * FROM users WHERE id = ?', [in_int('id')]);
            if (!$u) {
                fail('المستخدم غير موجود', 404);
            }
            if ((int)$u['id'] === (int)current_user()['id']) {
                fail('لا يمكنك حذف حسابك');
            }
            guard_user($u);
            if ($u['last_login'] || q_val('SELECT COUNT(*) FROM activity_log WHERE user_id = ? OR impersonator_id = ?', [$u['id'], $u['id']])) {
                fail('استُخدم هذا الحساب على النظام وله سجل عمليات، لذا لا يمكن حذفه. أوقفه بدلًا من الحذف');
            }
            q('DELETE FROM users WHERE id = ?', [$u['id']]);
            log_activity('حذف مستخدم', 'user', $u['id'], $u['username'] . ' — ' . $u['name']);
            return ['ok' => true];

        // الموظفين لقائمة "مربوط بموظف" في نموذج المستخدم
        case 'users.employee_options':
            need('user_save');
            return q_all('SELECT e.id, e.name, e.code, e.department, u.id AS user_id, u.username FROM employees e LEFT JOIN users u ON u.employee_id = e.id
                WHERE e.active = 1 ORDER BY e.name');

        case 'users.save':
            need('user_save');
            $id = in_int('id');
            $row = [
                'username' => in_str('username', 64),
                'name' => in_str('name'),
                'role' => 'user',
                'active' => in('active', 1) ? 1 : 0,
                'email' => in_str('email'),
            ];
            if ($row['email'] !== '' && !filter_var($row['email'], FILTER_VALIDATE_EMAIL)) {
                fail('البريد الإلكتروني غير صحيح');
            }
            if ($row['username'] === '' || $row['name'] === '') {
                fail('اسم المستخدم والاسم مطلوبان');
            }
            if (!preg_match('/^[A-Za-z0-9._-]{3,64}$/', $row['username'])) {
                fail('اسم المستخدم بالإنجليزية فقط (حروف وأرقام . _ -)');
            }
            if (q_val('SELECT id FROM users WHERE username = ? AND id <> ?', [$row['username'], $id ?: 0])) {
                fail('اسم المستخدم مستخدم بالفعل');
            }
            $me = current_user();
            $old = $id ? q_one('SELECT * FROM users WHERE id = ?', [$id]) : null;
            if ($id && !$old) {
                fail('المستخدم غير موجود', 404);
            }
            // الصلاحيات بالقطعة (للمستخدم العادي)، و«طلبات الشراء» متاحة للكل فمش بتتخزن
            $perms = array_values(array_diff(array_intersect(array_keys(perms_available()), array_map('strval', (array)in('perms', []))), ['buy']));
            if ($id === (int)$me['id']) {
                // حسابك أنت: مينفعش توقفه ولا تغيّر صلاحياته (علشان ماتقفلش على نفسك)
                $oldPerms = array_values(array_diff(user_perms($old), ['buy']));
                sort($oldPerms);
                $cmp = $perms;
                sort($cmp);
                if (!$row['active'] || $cmp != $oldPerms) {
                    fail('لا يمكنك إيقاف حسابك أو تغيير صلاحياتك');
                }
            }
            // اللي بيدير المستخدمين مايلمسش حساب عنده صلاحيات أكتر منه، ومايدّيش صلاحية مش معاه
            // (إلا الصلاحيات البسيطة: عهدتي وطلب الصيانة وتقديم الطلبات)
            if ($old) {
                guard_user($old);
            }
            if ($extra = array_diff($perms, $me['perms'], BASIC_PERMS)) {
                fail('لا يمكنك منح صلاحية ليست لديك: ' . implode('، ', array_map(function ($p) {
                    return PERMS[$p]['label'];
                }, $extra)));
            }
            $row['perms'] = json_encode($perms);
            // الوظائف اللي اتعلّمت على المستخدم (للعرض في "الصلاحيات الشائعة")
            $validTitles = array_map('intval', array_column(q_all('SELECT id FROM job_titles'), 'id'));
            $row['titles'] = json_encode(array_values(array_intersect($validTitles, array_map('intval', (array)in('titles', [])))));
            // ربط الحساب ببيانات موظف (لازم لصلاحية "عهدتي")، والموظف الواحد له حساب واحد بس
            $empId = in_int('employee_id') ?: null;
            if ($empId) {
                $emp = q_one('SELECT id, name FROM employees WHERE id = ?', [$empId]);
                if (!$emp) {
                    fail('الموظف غير موجود');
                }
                if ($other = q_val('SELECT username FROM users WHERE employee_id = ? AND id <> ?', [$empId, $id ?: 0])) {
                    fail('الموظف ' . $emp['name'] . ' له حساب دخول بالفعل (' . $other . ')');
                }
            }
            if (in_array('pg_mycustody', $perms, true) && !$empId) {
                fail('صلاحية «عهدتي» تتطلب ربط الحساب بموظف');
            }
            $row['employee_id'] = $empId;
            $pw = (string)in('password', '');
            $pwReset = false;
            if ($pw !== '') {
                if ($err = password_policy_error($pw, $row['username'])) {
                    fail($err);
                }
                // كلمة مرور مؤقتة: صاحب الحساب لازم يغيّرها أول ما يدخل، وجلساته القائمة بتتقفل
                $row['password_hash'] = password_make($pw);
                $row['must_change'] = 1;
                $row['password_changed_at'] = now();
                $pwReset = (bool)$id;
            } elseif (!$id) {
                fail('كلمة المرور مطلوبة للمستخدم الجديد');
            }
            if ($id) {
                update('users', $id, $row);
                if ($pwReset) {
                    revoke_user_sessions($id);
                }
            } else {
                $row['created_at'] = now();
                $id = insert('users', $row);
            }
            // السجل بيحتفظ بالصلاحيات قبل وبعد (من غير كلمة المرور طبعًا)
            $detail = $row['username'];
            if ($old && json_encode(array_values(user_perms($old))) !== $row['perms']) {
                $detail .= ' — الصلاحيات: ' . implode('، ', array_values(user_perms($old))) . ' ← ' . implode('، ', $perms);
            }
            log_activity($pwReset ? 'حفظ مستخدم وإعادة تعيين كلمة المرور' : 'حفظ مستخدم', 'user', $id, $detail);
            return ['id' => $id];

        // إلغاء التحقق بخطوتين لمستخدم فقد موبايله (المدير)
        case 'users.mfa_reset':
            need('user_save');
            $u = q_one('SELECT * FROM users WHERE id = ?', [in_int('id')]);
            if (!$u) {
                fail('المستخدم غير موجود', 404);
            }
            guard_user($u);
            update('users', $u['id'], ['totp_secret' => null, 'totp_enabled' => 0, 'totp_last' => 0]);
            revoke_user_sessions($u['id']);
            log_activity('إلغاء التحقق بخطوتين لمستخدم', 'user', $u['id'], $u['username']);
            return ['ok' => true];

        // ---------- نظام الـ HR
        case 'hr.org':
            return hr_org();
        case 'hr.link_alerts':
            return hr_link_alerts();
        case 'hr.dept_save':
            return hr_dept_save();
        case 'hr.dept_delete':
            return hr_dept_delete();
        case 'hr.place':
            return hr_place();
        case 'hr.rates_save':
            return hr_rates_save();
        case 'hr.hire':
            return hr_hire();

        case 'hr.reasons_save':
            return hr_reasons_save();

        case 'hr.position_save':
            return hr_position_save();

        case 'hr.position_delete':
            return hr_position_delete();
        case 'hr.leave_start':
            return hr_leave_start();
        case 'hr.leave_cancel':
            return hr_leave_cancel();
        case 'hr.offboard_check':
            return hr_offboard_check();
        case 'hr.certify':
            return hr_certify();
        case 'hr.profile':
            return hr_profile();
        case 'hr.user_options':
            return hr_user_options();
        case 'hr.link_user':
            return hr_link_user();
        case 'hr.contract_save':
            return hr_contract_save();
        case 'hr.contract_delete':
            return hr_contract_delete();
        case 'hr.doc_upload':
            return hr_doc_upload();
        case 'hr.doc_delete':
            return hr_doc_delete();
        case 'hr.file':
            hr_send_file();
            break;

        // ---------- بوابة الموظف "عهدتي" وطلبات الصيانة
        case 'my.custody':
            return my_custody();

        case 'my.maintenance_add':
            return my_maintenance_add();

        case 'maint.list':
            return maint_list();

        // ---------- طلبات الشراء
        case 'pr.list':
            return pr_list();
        case 'pr.get':
            return pr_get();
        case 'pr.save':
            return pr_save();
        case 'pr.action':
            return pr_action();
        case 'pr.attach':
            return pr_attach();
        case 'pr.file_delete':
            return pr_file_delete();
        case 'pr.file':
            pr_send_file();
            break;
        case 'fin.settings_save':
            return fin_lists_save();

        case 'fin.settings':
            return fin_settings();
        case 'fin.filter_options':
            return fin_filter_options();
        case 'req.counts':
            return req_counts();

        case 'maint.review_list':
            return maint_review_list();

        case 'maint.review':
            return maint_review();


        case 'maint.update':
            return maint_update();

        // ---------- إعدادات الأصناف (أنواع الأصناف وحقولها)
        case 'types.list':
            need('pg_types');
            return types_settings_view();

        case 'types.save':
            return save_type();

        case 'types.delete':
            return delete_type();

        case 'types.reorder':
            return reorder_types();

        // ---------- activity log
        case 'log.list':
            need('pg_log');
            return q_all('SELECT l.*, u.name AS user_name, a.name AS impersonator_name FROM activity_log l
                LEFT JOIN users u ON u.id = l.user_id LEFT JOIN users a ON a.id = l.impersonator_id ORDER BY l.id DESC LIMIT 500');

        // ---------- ملف Excel موحّد لكل البيانات (تصدير / قالب / استيراد)
        case 'data.export':
        case 'data.template':
            dx_sys(in_str('sys', 8) ?: 'assets');
            need(dx_perm($action === 'data.export' ? 'export' : 'import'));
            dx_need_lib();
            $tpl = $action === 'data.template';
            $tmp = tempnam(dx_imports_dir(), 'x');
            $counts = dx_write_workbook($tmp, $tpl ? 'template' : 'export');
            log_activity($tpl ? 'تحميل قالب الاستيراد' : 'تصدير بيانات Excel', 'data', null, DX_SYSTEMS[dx_sys()]['label'] . ' — ' . ($tpl ? dx_version() : implode('، ', array_map(function ($k, $n) {
                return dx_spec()[$k]['name'] . ' ' . $n;
            }, array_keys($counts), $counts))));
            $fn = DX_SYSTEMS[dx_sys()]['file'];
            dx_send_xlsx($tmp, $tpl ? $fn . '-import-template.xlsx' : $fn . '-data-' . date('Y-m-d-His') . '.xlsx');
            break;

        case 'data.import_preview':
            dx_sys(in_str('sys', 8) ?: 'assets');
            return dx_import_preview();

        case 'data.import_commit':
            dx_sys(in_str('sys', 8) ?: 'assets');
            return dx_import_commit();

        case 'data.import_report':
            dx_sys(in_str('sys', 8) ?: 'assets');
            need(dx_perm('import'));
            dx_need_lib();
            $meta = dx_meta_load(in('token'));
            $tmp = tempnam(dx_imports_dir(), 'x');
            xlsx_write($tmp, dx_report_workbook($meta), ['title' => 'تقرير استيراد']);
            dx_send_xlsx($tmp, 'custody-import-report-' . date('Y-m-d-His') . '.xlsx');
            break;

        // ---------- excel (csv)
        case 'export':
            $what = in('what');
            if ($what === 'hr') {
                hr_export_csv();
            }
            if ($what === 'users') {
                // تصدير المستخدمين وصلاحياتهم
                need('pg_users');
                $titleNames = array_column(q_all('SELECT id, name FROM job_titles'), 'name', 'id');
                $rows = array_map(function ($u) use ($titleNames) {
                    $details = implode('، ', array_map(function ($p) { return PERMS[$p]['label']; }, array_diff(user_perms($u), ['buy'])));
                    $tn = implode('، ', array_filter(array_map(function ($t) use ($titleNames) { return $titleNames[(int)$t] ?? null; }, json_decode((string)$u['titles'], true) ?: [])));
                    return [$u['username'], $u['name'], $u['email'], ROLES[$u['role']] ?? $u['role'], ($tn ? $tn . ' — ' : '') . $details,
                        $u['employee_name'], $u['active'] ? 'نشط' : 'موقوف', $u['last_login']];
                }, q_all('SELECT u.*, e.name AS employee_name FROM users u LEFT JOIN employees e ON e.id = u.employee_id ORDER BY u.id'));
                csv_out('users-' . today() . '.csv', ['اسم المستخدم', 'الاسم بالكامل', 'البريد الإلكتروني', 'الصلاحية', 'تفاصيل الصلاحية', 'الموظف المرتبط', 'الحالة', 'آخر دخول'], $rows);
            }
            need('excel_export');
            // عند تحديد نوع (لاب توب / موبايل / شريحة) تُصدَّر كل حقوله في أعمدة منفصلة
            $typeDef = asset_types()[in_str('type', 16)] ?? null;
            $specHeads = $typeDef ? array_column($typeDef['fields'], 'label') : ['النوع', serial_heading(array_keys(used_types())), 'المواصفات', 'الملحقات'];
            $specCells = function ($r) use ($typeDef) {
                if (!$typeDef) {
                    return [$r['type_label'], $r['serial_no'], $r['specs_text'], $r['accessories_text']];
                }
                return array_map(function ($f) use ($r) {
                    $v = $r['specs'][$f['key']] ?? '';
                    return is_array($v) ? implode('، ', $v) : $v;
                }, $typeDef['fields']);
            };
            if ($what === 'handovers') {
                $rows = array_map(function ($h) {
                    return [$h['doc_no'], $h['type'] === 'out' ? 'تسليم' : 'مرتجع', $h['doc_date'], $h['employee_name'], $h['department'], $h['items_count'],
                        ack_status_text($h['ack_at'], $h['paper_signed_on']), $h['paper_signed_on'], $h['paper_by_name'], $h['paper_uploaded_at'],
                        $h['created_by_name']];
                }, handovers_query());
                csv_out('handovers-' . today() . '.csv', ['رقم السند', 'النوع', 'التاريخ', 'الموظف', 'القسم', 'عدد الأصناف', 'حالة التوقيع',
                    'تاريخ التوقيع على الإقرار', 'رفع الإقرار', 'وقت رفع الإقرار', 'بواسطة'], $rows);
            }
            if ($what === 'custody') {
                $rows = array_map(function ($r) use ($specCells) {
                    return array_merge([$r['out_doc_no'], $r['employee_code'], $r['employee_name'], $r['department'], $r['code'], $r['item_name']], $specCells($r),
                        [$r['value'], $r['assigned_at'], $r['condition_out'], ack_status_text($r['out_ack_at'], $r['out_paper_on']), $r['returned_at'], $r['condition_in'], $r['in_doc_no'], $r['item_status']]);
                }, custody_query());
                csv_out('custody-' . today() . '.csv', array_merge(['رقم سند التسليم', 'كود الموظف', 'الموظف', 'القسم', 'كود الأصل', 'الصنف'], $specHeads,
                    ['القيمة', 'تاريخ التسليم', 'الحالة عند التسليم', 'توقيع الموظف', 'تاريخ المرتجع', 'الحالة عند المرتجع', 'رقم سند المرتجع', 'حالة العهدة الحالية']), $rows);
            }
            if ($what === 'items') {
                $rows = array_map(function ($r) use ($specCells) {
                    $lifeText = ['ok' => 'سليم', 'soon' => 'قارب على الانتهاء', 'expired' => 'انتهى', 'none' => ''][$r['life_state']];
                    return array_merge([$r['code'], $r['name']], $specCells($r),
                        [$r['purchase_date'], $r['value'], $r['life_months'], $r['life_end'], $lifeText,
                            $r['item_condition'], $r['status'], $r['holder_name'] ? $r['holder_name'] . ($r['holder_department'] ? ' — ' . $r['holder_department'] : '') : 'لا يوجد (ملكية المؤسسة)',
                            $r['assigned_at'], $r['out_doc_no'], $r['location'], $r['notes']]);
                }, items_query());
                csv_out('items-' . today() . '.csv', array_merge(['كود الأصل', 'الصنف'], $specHeads,
                    ['تاريخ الشراء', 'القيمة', 'العمر الافتراضي (شهور)', 'نهاية العمر الافتراضي', 'حالة العمر الافتراضي',
                        'الحالة الفنية', 'الحالة', 'العهدة', 'تاريخ التسليم', 'سند التسليم', 'المكان', 'ملاحظات']), $rows);
            }
            if ($what === 'employees') {
                $rows = array_map(function ($r) {
                    return [$r['code'], $r['name'], $r['national_id'], $r['department'], $r['job_title'], $r['branch'], $r['phone'], $r['email'],
                        $r['active'] ? 'نشط' : 'موقوف', $r['active_count'], $r['active_value']];
                }, employees_query());
                csv_out('employees-' . today() . '.csv', ['الكود', 'الاسم', 'الرقم القومي', 'القسم', 'الوظيفة', 'الفرع', 'الموبايل', 'البريد', 'الحالة',
                    'عدد أصناف العهدة', 'قيمة العهدة'], $rows);
            }
            fail('نوع التصدير غير معروف');
    }
    fail('إجراء غير معروف', 404);
}

// ---------------------------------------------------------------- bootstrap

start_session();
security_headers(false);
header('Cache-Control: no-store');
// الطلبات اللي بيعملها المستخدم بنفسه بتبعت X-Activity، أما فحص الجلسة في الخلفية فلا
if (($_SERVER['HTTP_X_ACTIVITY'] ?? '') === '1') {
    mark_activity();
}
$INPUT = $_GET;
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = (string)($_GET['action'] ?? '');

try {
    if ($method === 'POST') {
        if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'multipart/form-data') === 0) {
            // رفع ملفات (الإقرار الموقّع). لو الطلب أكبر من post_max_size بيوصل فاضي
            $INPUT = array_merge($_GET, $_POST);
            if (!$_POST && !$_FILES && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
                fail('إجمالي حجم الملفات أكبر من المسموح على الخادم (' . cfg('scan_max_total_mb') . ' م.ب)', 413);
            }
        } else {
            $body = json_decode(file_get_contents('php://input') ?: '[]', true);
            $INPUT = array_merge($_GET, is_array($body) ? $body : []);
        }
        if (!hash_equals($_SESSION['csrf'], (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ''))) {
            if (empty($_SESSION['uid']) && !in_array($action, ['auth.login', 'auth.mfa'], true)) {
                fail(session_end_message(), 401);
            }
            fail('انتهت صلاحية الصفحة، أعد تحميلها', 419);
        }
    } elseif (!in_array($action, ['auth.me', 'auth.session', 'dashboard', 'lookups', 'employees.list', 'employees.get', 'items.list', 'items.get', 'items.status_counts',
        'custody.list', 'handovers.list', 'handovers.get', 'users.list', 'log.list', 'export', 'items.ref_options', 'types.list', 'my.custody', 'maint.list', 'titles.list', 'pr.list', 'pr.get', 'pr.file', 'users.employee_options', 'hr.org', 'hr.profile', 'hr.user_options', 'hr.file', 'handovers.scan_file', 'sync.version',
        'data.export', 'data.template', 'data.import_report', 'fin.settings', 'maint.review_list', 'fin.filter_options', 'req.counts', 'hr.link_alerts'], true)) {
        fail('طريقة الطلب غير مسموحة', 405);
    }
    // كلمة مرور مؤقتة أو تحقق بخطوتين إلزامي: مفيش أي إجراء غير تغيير كلمة المرور / إعداد التحقق (على السيرفر مش الشاشة بس)
    $cu = !empty($_SESSION['uid']) ? current_user() : null;
    if ($cu && empty($_SESSION['imp_admin']) && !in_array($action, ['auth.me', 'auth.session', 'auth.logout', 'auth.change_password', 'auth.mfa_setup', 'auth.mfa_enable', 'sync.version'], true)) {
        if ((int)$cu['must_change']) {
            fail('يجب تغيير كلمة المرور المؤقتة أولًا', 403);
        }
        if (!$cu['totp_enabled'] && mfa_required_for($cu['perms'])) {
            fail('يجب تفعيل التحقق بخطوتين لحسابك أولًا', 403);
        }
    }
    // كل طلب حفظ في معاملة واحدة (يا كله يتسجل يا ولا حاجة). الدخول برّه المعاملة علشان تسجيل المحاولات الفاشلة يفضل محفوظ
    $inTx = $method === 'POST' && !in_array($action, ['auth.login', 'auth.mfa'], true);
    if ($inTx) {
        tx_begin();
    }
    $result = handle($action);
    if ($inTx) {
        tx_commit();
    }
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => true, 'data' => $result], JSON_UNESCAPED_UNICODE);
} catch (ApiError | DxError $e) {
    if (tx_active()) {
        tx_rollback();
    }
    http_response_code($e->getCode() ?: 400);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    if (tx_active()) {
        tx_rollback();
    }
    $known = $e instanceof PDOException ? db_constraint_message($e) : null;
    if (!$known) {
        error_log('[custody] ' . $e);
    }
    http_response_code($known ? $known[1] : 500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => $known ? $known[0] : 'حدث خطأ غير متوقع في الخادم'], JSON_UNESCAPED_UNICODE);
}
