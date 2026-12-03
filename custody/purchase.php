<?php
// نظام المشتريات والمصروفات: نوعين من الطلبات بنفس الدورة
//   purchase = طلب شراء (PR)، و expense = استرداد مصروفات (EC: موظف دفع حاجة من جيبه وعايز فلوسه)
// الدورة: مقدم الطلب ← مديره المباشر يوافق (صلاحية «موافقة المدير المباشر») ← اللجنة (كل اللي معاهم «التصويت في اللجنة»
//   وكلهم لازم يوافقوا) ← التنفيذ: «تم الشراء» لطلب الشراء و«تم الصرف» للمصروفات. وأي رفض بيقفل الطلب.
// الرؤية: كل واحد طلباته، والمدير طلبات اللي تحته، واللي معاه «مشاهدة كل الطلبات» كل الطلبات.

const PR_KINDS = ['purchase' => 'طلب شراء', 'expense' => 'استرداد مصروفات'];
// قوائم «إعدادات الطلبات»: بتظهر كقوائم اختيار في النماذج وكفلاتر في الجداول (الافتراضي لحد ما تتعدّل)
const FIN_LISTS = [
    'pr_categories' => ['label' => 'تصنيف طلب الشراء', 'values' => ['أدوات مكتبية', 'أجهزة وإلكترونيات', 'أثاث', 'قطع غيار', 'خدمات', 'أخرى']],
    'units' => ['label' => 'وحدات القياس', 'values' => ['قطعة', 'علبة', 'رزمة', 'كرتونة', 'متر', 'لتر', 'طقم']],
    'ec_categories' => ['label' => 'نوع المصروف', 'values' => ['مواصلات', 'ضيافة', 'شحن رصيد', 'مستلزمات', 'صيانة سيارة', 'أخرى']],
    'maint_categories' => ['label' => 'نوع العطل', 'values' => ['الجهاز لا يعمل', 'الشاشة', 'البطارية والشحن', 'لوحة المفاتيح والماوس', 'الشبكة والإنترنت', 'البرامج والنظام', 'أخرى']],
];

function fin_lists()
{
    static $l = null;
    if ($l === null) {
        $v = json_decode((string)q_val("SELECT v FROM meta WHERE k = 'fin_lists'"), true) ?: [];
        $l = [];
        foreach (FIN_LISTS as $k => $d) {
            $l[$k] = isset($v[$k]) && is_array($v[$k]) ? array_values($v[$k]) : $d['values'];
        }
    }
    return $l;
}

function fin_lists_save()
{
    need('pg_finsettings');
    $out = [];
    foreach (FIN_LISTS as $k => $d) {
        $vals = [];
        foreach ((array)in($k, []) as $x) {
            $x = trim(mb_substr((string)$x, 0, 100));
            if ($x !== '' && !in_array($x, $vals, true)) {
                $vals[] = $x;
            }
        }
        $out[$k] = $vals;
    }
    $json = json_encode($out, JSON_UNESCAPED_UNICODE);
    if (!q("UPDATE meta SET v = ? WHERE k = 'fin_lists'", [$json])->rowCount() && !q_val("SELECT COUNT(*) FROM meta WHERE k = 'fin_lists'")) {
        q("INSERT INTO meta (k, v) VALUES ('fin_lists', ?)", [$json]);
    }
    log_activity('تعديل إعدادات الطلبات', null, null, implode('، ', array_map(function ($k) use ($out) { return FIN_LISTS[$k]['label'] . ' (' . count($out[$k]) . ')'; }, array_keys($out))));
    return ['ok' => true];
}

// صفحات النظام (أي واحدة منهم بتسمح بقراءة الطلبات اللي في نطاقه)
const FIN_PAGES = ['pg_purchases', 'pg_committee'];
const PR_STATUSES = [
    'manager' => 'بانتظار موافقة المدير',
    'committee' => 'بانتظار موافقة اللجنة',
    'exec' => 'بانتظار التنفيذ',
    'done' => 'تم التنفيذ',
    'rejected' => 'مرفوض',
    'cancelled' => 'ملغى',
];
// أسماء مرحلة التنفيذ: طلب الشراء بيشتريه مدير المشتريات، والمصروفات بيصرفها مسؤول الصرف
const PR_EXEC_STATUSES = ['exec' => 'بانتظار الشراء', 'done' => 'تم الشراء'];
const EC_STATUSES = ['exec' => 'بانتظار الصرف', 'done' => 'تم الصرف'];

function pr_status_label($kind, $st)
{
    return ($kind === 'expense' ? EC_STATUSES : PR_EXEC_STATUSES)[$st] ?? (PR_STATUSES[$st] ?? $st);
}

// المستخدمين النشطين اللي معاهم صلاحية معيّنة (أعضاء اللجنة = «التصويت في اللجنة»)
function users_with_perm($perm)
{
    static $cache = [];
    if (!isset($cache[$perm])) {
        $cache[$perm] = [];
        foreach (q_all("SELECT id, role, perms FROM users WHERE active = 1 AND role <> 'admin' ORDER BY id") as $u) {
            if (in_array($perm, user_perms($u), true)) {
                $cache[$perm][] = (int)$u['id'];
            }
        }
    }
    return $cache[$perm];
}

// أعضاء اللجنة
function fin_members()
{
    return users_with_perm('fin_vote');
}

function fin_is_member()
{
    return in_array((int)current_user()['id'], fin_members(), true);
}

// تم الشراء / تم الصرف: صلاحية لكل نوع
function fin_is_exec($kind)
{
    return can($kind === 'expense' ? 'ec_done' : 'pr_done');
}

// بيانات المستخدم في النظام ده (بتروح للواجهة مع auth.me)
function fin_me()
{
    if (!current_user()) {
        return null;
    }
    $names = array_column(q_all('SELECT id, name FROM users'), 'name', 'id');
    return ['member' => fin_is_member(), 'exec_purchase' => fin_is_exec('purchase'), 'exec_expense' => fin_is_exec('expense'),
        'members' => array_values(array_map(function ($id) use ($names) { return $names[$id] ?? ''; }, fin_members()))];
}

// بيشوف كل الطلبات؟
function fin_sees_all()
{
    return can('fin_all');
}

function pr_no($kind, $id, $date)
{
    return ($kind === 'expense' ? 'EC' : 'PR') . '-' . substr($date, 0, 4) . '-' . str_pad((string)$id, 5, '0', STR_PAD_LEFT);
}

// الموظفين اللي المستخدم يشوف طلباتهم: نفسه + اللي تحته في الهيكل (null = الكل)
function pr_scope_ids()
{
    if (fin_sees_all()) {
        return null;
    }
    $u = current_user();
    $ids = $u['employee_id'] ? [(int)$u['employee_id']] : [];
    $depts = manager_dept_ids();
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
            i.code AS maint_item_code, i.name AS maint_item_name
        FROM purchase_requests r
        LEFT JOIN employees e ON e.id = r.employee_id
        LEFT JOIN users u ON u.id = r.user_id
        LEFT JOIN users mu ON mu.id = r.manager_user_id
        LEFT JOIN users du ON du.id = r.done_by
        LEFT JOIN users ru ON ru.id = r.rejected_by
        LEFT JOIN maintenance_requests m ON m.id = r.maint_id
        LEFT JOIN items i ON i.id = m.item_id
        WHERE $where ORDER BY r.id DESC LIMIT 1000", $params);
    if (!$rows) {
        return [];
    }
    $ph = implode(',', array_fill(0, count($rows), '?'));
    $ids = array_column($rows, 'id');
    $items = [];
    foreach (q_all("SELECT * FROM purchase_request_items WHERE request_id IN ($ph) ORDER BY id", $ids) as $it) {
        $items[(int)$it['request_id']][] = ['description' => $it['description'], 'qty' => (float)$it['qty'], 'unit' => $it['unit'],
            'est_price' => $it['est_price'] !== null ? (float)$it['est_price'] : null, 'spent_on' => $it['spent_on'], 'notes' => $it['notes']];
    }
    $votes = [];
    foreach (q_all("SELECT v.*, u.name AS user_name FROM purchase_request_votes v LEFT JOIN users u ON u.id = v.user_id WHERE v.request_id IN ($ph) ORDER BY v.id", $ids) as $v) {
        $votes[(int)$v['request_id']][(int)$v['user_id']] = ['user_id' => (int)$v['user_id'], 'user_name' => $v['user_name'], 'decision' => $v['decision'], 'note' => $v['note'], 'at' => $v['created_at']];
    }
    $mgrNames = array_column(q_all('SELECT id, name FROM employees'), 'name', 'id');
    $userNames = array_column(q_all('SELECT id, name FROM users'), 'name', 'id');
    $members = fin_members();
    $me = (int)current_user()['id'];
    $super = is_super_role(current_user()['role']);
    return array_map(function ($r) use ($items, $mgrNames, $userNames, $votes, $members, $me, $super) {
        $r['items'] = $items[(int)$r['id']] ?? [];
        $r['total'] = array_sum(array_map(function ($i) { return $i['est_price'] === null ? 0 : $i['qty'] * $i['est_price']; }, $r['items']));
        $r['kind_label'] = PR_KINDS[$r['kind']] ?? $r['kind'];
        $r['status_label'] = pr_status_label($r['kind'], $r['status']);
        $r['managers'] = array_values(array_map(function ($id) use ($mgrNames) { return $mgrNames[$id] ?? ''; }, pr_managers_of($r['employee_id'])));
        // اللجنة: وهي مستنية بيظهر كل الأعضاء الحاليين ورأي كل واحد، وبعدها اللي صوّتوا بس
        $v = $votes[(int)$r['id']] ?? [];
        $list = $r['status'] === 'committee' ? array_values(array_unique(array_merge($members, array_keys($v)))) : array_keys($v);
        $r['committee'] = array_map(function ($uid) use ($v, $userNames) {
            return ['user_id' => $uid, 'name' => $userNames[$uid] ?? '', 'vote' => $v[$uid] ?? null];
        }, $list);
        $mine = (int)$r['user_id'] === $me;
        $r['can_approve'] = $r['status'] === 'manager' && ((can('fin_approve') && pr_is_manager_of($r)) || $super);
        $r['can_vote'] = $r['status'] === 'committee' && in_array($me, $members, true) && !isset($v[$me]);
        $r['can_execute'] = $r['status'] === 'exec' && fin_is_exec($r['kind']);
        $r['can_cancel'] = $mine && $r['status'] === 'manager';
        return $r;
    }, $rows);
}

function pr_list()
{
    need_any(FIN_PAGES);
    $where = ['1=1'];
    $params = [];
    $ids = pr_scope_ids();
    if ($ids !== null) {
        $where[] = '(r.user_id = ?' . ($ids ? ' OR r.employee_id IN (' . implode(',', $ids) . ')' : '') . ')';
        $params[] = current_user()['id'];
    }
    if (isset(PR_KINDS[$k = in_str('kind', 16)])) {
        $where[] = 'r.kind = ?';
        $params[] = $k;
    }
    $st = in_str('status', 16);
    if ($st === 'open') {
        $where[] = "r.status IN ('manager', 'committee', 'exec')";
    } elseif (isset(PR_STATUSES[$st])) {
        $where[] = 'r.status = ?';
        $params[] = $st;
    }
    $mine = in_str('mine', 4);
    if ($mine === '1') {
        $where[] = 'r.user_id = ?';
        $params[] = current_user()['id'];
    } elseif ($mine === 'appr') {
        // اللي مستني إجراء مني (موافقة كمدير، أو صوت في اللجنة، أو تنفيذ)
        $where[] = "r.status IN ('manager', 'committee', 'exec')";
    }
    if (($s = in_str('q')) !== '') {
        $where[] = "(r.req_no LIKE ? ESCAPE '!' OR e.name LIKE ? ESCAPE '!' OR u.name LIKE ? ESCAPE '!' OR r.purpose LIKE ? ESCAPE '!'
            OR r.id IN (SELECT request_id FROM purchase_request_items WHERE description LIKE ? ESCAPE '!'))";
        array_push($params, like($s), like($s), like($s), like($s), like($s));
    }
    if (($cat = in_str('category', 100)) !== '') {
        $where[] = 'r.category = ?';
        $params[] = $cat;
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
    if ($mine === 'appr') {
        $rows = array_values(array_filter($rows, function ($r) { return $r['can_approve'] || $r['can_vote'] || $r['can_execute']; }));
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
    need_any(FIN_PAGES);
    return pr_get_row(in_int('id'));
}

// الأصناف: طلب الشراء = وصف + كمية + وحدة + تكلفة الوحدة التقديرية، والمصروفات = بيان + تاريخ الدفع + المبلغ
function pr_read_items($kind)
{
    $out = [];
    foreach ((array)in('items', []) as $it) {
        $d = trim(mb_substr((string)($it['description'] ?? ''), 0, 500));
        if ($d === '') {
            continue;
        }
        $notes = trim(mb_substr((string)($it['notes'] ?? ''), 0, 500));
        if ($kind === 'expense') {
            $amount = (float)($it['amount'] ?? $it['est_price'] ?? 0);
            if ($amount <= 0 || $amount > 100000000) {
                fail('اكتب المبلغ المدفوع في: ' . $d);
            }
            $date = trim((string)($it['spent_on'] ?? ''));
            if ($date !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
                fail('صيغة التاريخ غير صحيحة في: ' . $d);
            }
            $out[] = ['description' => $d, 'qty' => 1, 'unit' => '', 'est_price' => round($amount, 2), 'spent_on' => $date ?: null, 'notes' => $notes];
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
        $out[] = ['description' => $d, 'qty' => $qty, 'unit' => trim(mb_substr((string)($it['unit'] ?? ''), 0, 40)), 'est_price' => $price, 'spent_on' => null, 'notes' => $notes];
    }
    if (!$out) {
        fail($kind === 'expense' ? 'أضف مصروفًا واحدًا على الأقل' : 'أضف صنفًا واحدًا على الأقل في الطلب');
    }
    if (count($out) > 50) {
        fail('الحد الأقصى 50 سطرًا في الطلب الواحد');
    }
    return $out;
}

// المرحلة اللي بعد موافقة المدير: اللجنة، ولو مفيش أعضاء متحددين يروح للتنفيذ على طول
function pr_after_manager()
{
    return fin_members() ? 'committee' : 'exec';
}

function pr_save()
{
    $u = current_user();
    $kind = in_str('kind', 16) === 'expense' ? 'expense' : 'purchase';
    need($kind === 'expense' ? 'ec_add' : 'pr_add');
    $purpose = in_str('purpose', 2000);
    if (mb_strlen($purpose) < 3) {
        fail($kind === 'expense' ? 'اكتب سبب المصروفات' : 'اكتب سبب الطلب أو الغرض منه');
    }
    $items = pr_read_items($kind);
    $maintId = $kind === 'purchase' ? in_int('maint_id') : null;
    if ($maintId) {
        need('maint_handle');
        if (!q_val('SELECT id FROM maintenance_requests WHERE id = ?', [$maintId])) {
            fail('طلب الصيانة غير موجود');
        }
    }
    $empId = $u['employee_id'] ? (int)$u['employee_id'] : null;
    // لو مالوش مدير مباشر (أعلى الهيكل أو حساب مش مربوط بموظف) الطلب بيروح للجنة على طول
    $status = pr_managers_of($empId) ? 'manager' : pr_after_manager();
    db()->beginTransaction();
    $id = insert('purchase_requests', ['req_no' => '', 'kind' => $kind, 'category' => in_str('category', 100) ?: null, 'employee_id' => $empId, 'user_id' => $u['id'], 'maint_id' => $maintId, 'purpose' => $purpose,
        'needed_by' => $kind === 'purchase' ? in_date('needed_by') : null, 'status' => $status, 'created_at' => now(), 'updated_at' => now()]);
    $no = pr_no($kind, $id, today());
    update('purchase_requests', $id, ['req_no' => $no]);
    foreach ($items as $it) {
        insert('purchase_request_items', $it + ['request_id' => $id]);
    }
    log_activity(PR_KINDS[$kind], 'purchase', $id, $no . ' — ' . count($items) . ' سطر' . ($maintId ? ' (صيانة #' . $maintId . ')' : '') . ($status !== 'manager' ? ' — أُحيل مباشرة: ' . pr_status_label($kind, $status) : ''));
    db()->commit();
    return ['id' => $id, 'req_no' => $no, 'status' => $status];
}

// approve: موافقة المدير، أو صوت موافقة من عضو اللجنة. reject: المدير أو عضو اللجنة أو المنفّذ.
// done: المنفّذ (تم الشراء / تم الصرف). cancel: صاحب الطلب قبل موافقة المدير
function pr_action()
{
    need_any(FIN_PAGES);
    $r = pr_get_row(in_int('id'));
    $op = in_str('op', 16);
    $note = in_str('note', 1000);
    $u = current_user();
    $row = ['updated_at' => now()];
    $vote = null;
    if ($op === 'approve' && $r['can_approve']) {
        $row += ['status' => pr_after_manager(), 'manager_user_id' => $u['id'], 'manager_at' => now(), 'manager_note' => $note];
        $msg = 'موافقة المدير على ' . $r['kind_label'];
    } elseif ($op === 'approve' && $r['can_vote']) {
        $vote = 'approve';
        $msg = 'موافقة عضو اللجنة على ' . $r['kind_label'];
    } elseif ($op === 'approve') {
        fail('لا يمكنك الموافقة على هذا الطلب');
    } elseif ($op === 'reject') {
        if (!$r['can_approve'] && !$r['can_vote'] && !$r['can_execute']) {
            fail('لا يمكنك رفض هذا الطلب');
        }
        if (mb_strlen($note) < 3) {
            fail('اكتب سبب الرفض');
        }
        if ($r['can_vote']) {
            $vote = 'reject';
        }
        $row += ['status' => 'rejected', 'rejected_by' => $u['id'], 'rejected_at' => now(), 'reject_reason' => $note, 'rejected_stage' => $r['status']];
        $msg = 'رفض ' . $r['kind_label'];
    } elseif ($op === 'done') {
        if (!$r['can_execute']) {
            fail('لا يمكنك تنفيذ هذا الطلب');
        }
        $row += ['status' => 'done', 'done_by' => $u['id'], 'done_at' => now(), 'done_note' => $note];
        $msg = ($r['kind'] === 'expense' ? 'صرف ' : 'تنفيذ ') . $r['kind_label'];
    } elseif ($op === 'cancel') {
        if (!$r['can_cancel']) {
            fail('لا يمكن إلغاء الطلب بعد موافقة المدير');
        }
        $row += ['status' => 'cancelled'];
        $msg = 'إلغاء ' . $r['kind_label'];
    } else {
        fail('إجراء غير معروف');
    }
    db()->beginTransaction();
    if ($vote) {
        insert('purchase_request_votes', ['request_id' => $r['id'], 'user_id' => $u['id'], 'decision' => $vote, 'note' => $note, 'created_at' => now()]);
        // لما كل أعضاء اللجنة الحاليين يوافقوا الطلب بيروح للتنفيذ
        if ($vote === 'approve') {
            $yes = array_map('intval', array_column(q_all("SELECT user_id FROM purchase_request_votes WHERE request_id = ? AND decision = 'approve'", [$r['id']]), 'user_id'));
            if (!array_diff(fin_members(), $yes)) {
                $row['status'] = 'exec';
                $msg .= ' — اكتملت موافقة اللجنة';
            }
        }
    }
    update('purchase_requests', $r['id'], $row);
    log_activity($msg, 'purchase', $r['id'], $r['req_no'] . ($note !== '' ? ' — ' . $note : ''));
    db()->commit();
    return ['ok' => true, 'status' => $row['status'] ?? $r['status']];
}

// طلبات الشراء المرتبطة بكل طلب صيانة (بتظهر في صفحة الصيانة)
function pr_by_maint(array $maintIds)
{
    if (!$maintIds) {
        return [];
    }
    $out = [];
    $ph = implode(',', array_fill(0, count($maintIds), '?'));
    foreach (q_all("SELECT id, req_no, status, kind, maint_id FROM purchase_requests WHERE maint_id IN ($ph) ORDER BY id", array_values($maintIds)) as $r) {
        $out[(int)$r['maint_id']][] = ['id' => (int)$r['id'], 'req_no' => $r['req_no'], 'status' => $r['status'], 'status_label' => pr_status_label($r['kind'], $r['status'])];
    }
    return $out;
}
