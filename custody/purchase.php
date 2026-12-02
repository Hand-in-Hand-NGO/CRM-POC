<?php
// طلبات الشراء: الموظف بيقدّم الطلب ← مديره المباشر بيوافق ← الإدارة (صلاحية purchase) بتنفّذه.
// كل واحد بيشوف طلباته، والمدير بيشوف طلبات اللي تحته، والإدارة بتشوف الكل.
// الطلب ممكن يتربط بطلب صيانة (قطع غيار يطلبها الـ IT وهو بيصلّح الجهاز).

const PR_STATUSES = [
    'manager' => 'بانتظار موافقة المدير',
    'admin' => 'بانتظار التنفيذ',
    'done' => 'تم التنفيذ',
    'rejected' => 'مرفوض',
    'cancelled' => 'ملغى',
];

function pr_no($id, $date)
{
    return 'PR-' . substr($date, 0, 4) . '-' . str_pad((string)$id, 5, '0', STR_PAD_LEFT);
}

// الموظفين اللي المستخدم يشوف طلباتهم: نفسه + اللي تحته في الهيكل (null = الكل)
function pr_scope_ids()
{
    if (can('purchase')) {
        return null;
    }
    $u = current_user();
    $ids = $u['employee_id'] ? [(int)$u['employee_id']] : [];
    $depts = team_dept_ids() ?: [];
    if ($depts) {
        $ph = implode(',', array_fill(0, count($depts), '?'));
        $ids = array_merge($ids, array_map('intval', array_column(q_all("SELECT id FROM employees WHERE dept_id IN ($ph)", $depts), 'id')));
    }
    return array_values(array_unique($ids));
}

// المديرين المباشرين لموظف (ممكن أكتر من مدير في الإدارة)
function pr_managers_of($employeeId)
{
    return $employeeId ? (hr_manager_sets()[(int)$employeeId] ?? []) : [];
}

// المستخدم الحالي هو المدير المباشر لصاحب الطلب؟
function pr_is_manager_of(array $r)
{
    $me = (int)(current_user()['employee_id'] ?? 0);
    return $me && in_array($me, pr_managers_of($r['employee_id']), true);
}

function pr_can_see(array $r)
{
    $ids = pr_scope_ids();
    return $ids === null || (int)$r['user_id'] === (int)current_user()['id'] || ($r['employee_id'] && in_array((int)$r['employee_id'], $ids, true));
}

function pr_rows($where = '1=1', array $params = [])
{
    $rows = q_all("SELECT r.*, e.name AS employee_name, e.code AS employee_code, e.department, e.job_title, u.name AS user_name,
            mu.name AS manager_user_name, du.name AS done_by_name, ru.name AS rejected_by_name,
            m.id AS maint_ref, i.code AS maint_item_code, i.name AS maint_item_name
        FROM purchase_requests r
        LEFT JOIN employees e ON e.id = r.employee_id
        LEFT JOIN users u ON u.id = r.user_id
        LEFT JOIN users mu ON mu.id = r.manager_user_id
        LEFT JOIN users du ON du.id = r.done_by
        LEFT JOIN users ru ON ru.id = r.rejected_by
        LEFT JOIN maintenance_requests m ON m.id = r.maint_id
        LEFT JOIN items i ON i.id = m.item_id
        WHERE $where ORDER BY CASE r.status WHEN 'manager' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, r.id DESC LIMIT 1000", $params);
    if (!$rows) {
        return [];
    }
    $items = [];
    $ph = implode(',', array_fill(0, count($rows), '?'));
    foreach (q_all("SELECT * FROM purchase_request_items WHERE request_id IN ($ph) ORDER BY id", array_column($rows, 'id')) as $it) {
        $items[(int)$it['request_id']][] = ['description' => $it['description'], 'qty' => (float)$it['qty'], 'unit' => $it['unit'],
            'est_price' => $it['est_price'] !== null ? (float)$it['est_price'] : null, 'notes' => $it['notes']];
    }
    $mgrNames = array_column(q_all('SELECT id, name FROM employees'), 'name', 'id');
    return array_map(function ($r) use ($items, $mgrNames) {
        $r['items'] = $items[(int)$r['id']] ?? [];
        $r['total'] = array_sum(array_map(function ($i) { return $i['est_price'] === null ? 0 : $i['qty'] * $i['est_price']; }, $r['items']));
        $r['status_label'] = PR_STATUSES[$r['status']] ?? $r['status'];
        $r['managers'] = array_values(array_map(function ($id) use ($mgrNames) { return $mgrNames[$id] ?? ''; }, pr_managers_of($r['employee_id'])));
        // الإجراءات المتاحة للمستخدم الحالي
        $mine = (int)$r['user_id'] === (int)current_user()['id'];
        $r['can_approve'] = $r['status'] === 'manager' && (pr_is_manager_of($r) || can('purchase'));
        $r['can_execute'] = $r['status'] === 'admin' && can('purchase');
        $r['can_cancel'] = $mine && $r['status'] === 'manager';
        return $r;
    }, $rows);
}

function pr_list()
{
    need('buy');
    $where = ['1=1'];
    $params = [];
    $ids = pr_scope_ids();
    if ($ids !== null) {
        $where[] = '(r.user_id = ?' . ($ids ? ' OR r.employee_id IN (' . implode(',', $ids) . ')' : '') . ')';
        $params[] = current_user()['id'];
    }
    $st = in_str('status', 16);
    if ($st === 'open') {
        $where[] = "r.status IN ('manager', 'admin')";
    } elseif (isset(PR_STATUSES[$st])) {
        $where[] = 'r.status = ?';
        $params[] = $st;
    }
    if (in_str('mine', 4) === '1') {
        $where[] = 'r.user_id = ?';
        $params[] = current_user()['id'];
    }
    // اللي مستني موافقتي أنا كمدير
    if (in_str('mine', 4) === 'appr') {
        $where[] = "r.status = 'manager'";
    }
    if (($s = in_str('q')) !== '') {
        $where[] = "(r.req_no LIKE ? ESCAPE '!' OR e.name LIKE ? ESCAPE '!' OR u.name LIKE ? ESCAPE '!' OR r.purpose LIKE ? ESCAPE '!'
            OR r.id IN (SELECT request_id FROM purchase_request_items WHERE description LIKE ? ESCAPE '!'))";
        array_push($params, like($s), like($s), like($s), like($s), like($s));
    }
    if ($from = in_date('from')) {
        $where[] = 'r.created_at >= ?';
        $params[] = $from;
    }
    if ($to = in_date('to')) {
        $where[] = 'r.created_at <= ?';
        $params[] = $to . ' 23:59:59';
    }
    $rows = pr_rows(implode(' AND ', $where), $params);
    if (in_str('mine', 4) === 'appr') {
        $rows = array_values(array_filter($rows, function ($r) { return $r['can_approve']; }));
    }
    return $rows;
}

function pr_get_row($id)
{
    $rows = pr_rows('r.id = ?', [(int)$id]);
    if (!$rows || !pr_can_see($rows[0])) {
        fail('الطلب غير موجود', 404);
    }
    return $rows[0];
}

function pr_get()
{
    need('buy');
    return pr_get_row(in_int('id'));
}

// الأصناف المطلوبة: وصف + كمية + وحدة + سعر تقديري (اختياري)
function pr_read_items()
{
    $out = [];
    foreach ((array)in('items', []) as $it) {
        $d = trim(mb_substr((string)($it['description'] ?? ''), 0, 500));
        if ($d === '') {
            continue;
        }
        $qty = (float)($it['qty'] ?? 1);
        if ($qty <= 0 || $qty > 100000) {
            fail('الكمية غير صحيحة في: ' . $d);
        }
        $price = ($it['est_price'] ?? '') === '' || $it['est_price'] === null ? null : (float)$it['est_price'];
        if ($price !== null && ($price < 0 || $price > 100000000)) {
            fail('السعر التقديري غير صحيح في: ' . $d);
        }
        $out[] = ['description' => $d, 'qty' => $qty, 'unit' => trim(mb_substr((string)($it['unit'] ?? ''), 0, 40)), 'est_price' => $price,
            'notes' => trim(mb_substr((string)($it['notes'] ?? ''), 0, 500))];
    }
    if (!$out) {
        fail('أضف صنفًا واحدًا على الأقل في الطلب');
    }
    if (count($out) > 50) {
        fail('الحد الأقصى 50 صنفًا في الطلب الواحد');
    }
    return $out;
}

function pr_save()
{
    need('buy');
    $u = current_user();
    $purpose = in_str('purpose', 2000);
    if (mb_strlen($purpose) < 3) {
        fail('اكتب سبب الطلب أو الغرض منه');
    }
    $items = pr_read_items();
    $maintId = in_int('maint_id');
    if ($maintId) {
        need('maint');
        if (!q_val('SELECT id FROM maintenance_requests WHERE id = ?', [$maintId])) {
            fail('طلب الصيانة غير موجود');
        }
    }
    $empId = $u['employee_id'] ? (int)$u['employee_id'] : null;
    // لو مالوش مدير مباشر (أعلى الهيكل أو حساب مش مربوط بموظف) الطلب بيروح للإدارة على طول
    $status = pr_managers_of($empId) ? 'manager' : 'admin';
    db()->beginTransaction();
    $id = insert('purchase_requests', ['req_no' => '', 'employee_id' => $empId, 'user_id' => $u['id'], 'maint_id' => $maintId, 'purpose' => $purpose,
        'needed_by' => in_date('needed_by'), 'status' => $status, 'created_at' => now(), 'updated_at' => now()]);
    $no = pr_no($id, today());
    update('purchase_requests', $id, ['req_no' => $no]);
    foreach ($items as $it) {
        insert('purchase_request_items', $it + ['request_id' => $id]);
    }
    log_activity('طلب شراء', 'purchase', $id, $no . ' — ' . count($items) . ' صنف' . ($maintId ? ' (صيانة #' . $maintId . ')' : '') . ($status === 'admin' ? ' — أُحيل للإدارة مباشرة' : ''));
    db()->commit();
    return ['id' => $id, 'req_no' => $no, 'status' => $status];
}

// approve / reject (المدير أو الإدارة)، done (الإدارة)، cancel (صاحب الطلب قبل موافقة المدير)
function pr_action()
{
    need('buy');
    $r = pr_get_row(in_int('id'));
    $op = in_str('op', 16);
    $note = in_str('note', 1000);
    $u = current_user();
    $row = ['updated_at' => now()];
    if ($op === 'approve') {
        if (!$r['can_approve']) {
            fail('لا يمكنك اعتماد هذا الطلب');
        }
        $row += ['status' => 'admin', 'manager_user_id' => $u['id'], 'manager_at' => now(), 'manager_note' => $note];
        $msg = 'موافقة المدير على طلب شراء';
    } elseif ($op === 'reject') {
        if (!$r['can_approve'] && !$r['can_execute']) {
            fail('لا يمكنك رفض هذا الطلب');
        }
        if (mb_strlen($note) < 3) {
            fail('اكتب سبب الرفض');
        }
        $row += ['status' => 'rejected', 'rejected_by' => $u['id'], 'rejected_at' => now(), 'reject_reason' => $note, 'rejected_stage' => $r['status']];
        $msg = 'رفض طلب شراء';
    } elseif ($op === 'done') {
        if (!$r['can_execute']) {
            fail('لا يمكنك تنفيذ هذا الطلب');
        }
        $row += ['status' => 'done', 'done_by' => $u['id'], 'done_at' => now(), 'done_note' => $note];
        $msg = 'تنفيذ طلب شراء';
    } elseif ($op === 'cancel') {
        if (!$r['can_cancel']) {
            fail('لا يمكن إلغاء الطلب بعد موافقة المدير');
        }
        $row += ['status' => 'cancelled'];
        $msg = 'إلغاء طلب شراء';
    } else {
        fail('إجراء غير معروف');
    }
    update('purchase_requests', $r['id'], $row);
    log_activity($msg, 'purchase', $r['id'], $r['req_no'] . ($note !== '' ? ' — ' . $note : ''));
    return ['ok' => true];
}

// طلبات الشراء المرتبطة بكل طلب صيانة (بتظهر في صفحة الصيانة)
function pr_by_maint(array $maintIds)
{
    if (!$maintIds) {
        return [];
    }
    $out = [];
    $ph = implode(',', array_fill(0, count($maintIds), '?'));
    foreach (q_all("SELECT id, req_no, status, maint_id FROM purchase_requests WHERE maint_id IN ($ph) ORDER BY id", array_values($maintIds)) as $r) {
        $out[(int)$r['maint_id']][] = ['id' => (int)$r['id'], 'req_no' => $r['req_no'], 'status' => $r['status'], 'status_label' => PR_STATUSES[$r['status']] ?? $r['status']];
    }
    return $out;
}
