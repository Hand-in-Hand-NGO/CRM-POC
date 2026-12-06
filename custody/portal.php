<?php
// بوابة الموظف "عهدتي": الموظف بيشوف العهدة اللي معاه بس، وبيطلب صيانة لجهاز منها.
// طلب الصيانة بيعدّي على نفس دورة الطلبات: المدير المباشر ← اللجنة (عضو يوافق ويسند لمنفّذ) ← بيوصل للـ IT
// في «طلبات الصيانة» (حالة «جاري الصيانة») والمنفّذ اللي اتسند له يقدر ينهيه.
const MAINT_OPEN = ['manager', 'committee', 'new', 'in_progress'];

// الموظف المربوط بالحساب الحالي (صفحة «عهدتي» أو «طلب صيانة» من صفحة الطلبات، والموظف نشط)
// employee_id: لمن لديه «عهدتي: عرض عهدة أي موظف» يفتح عهدة موظف آخر
function portal_employee($optional = false)
{
    need_any(['pg_mycustody', 'maint_request', 'mycustody_all']);
    $u = current_user();
    $other = in_int('employee_id');
    if ($other && can('mycustody_all')) {
        $e = q_one('SELECT * FROM employees WHERE id = ?', [$other]);
        if (!$e || !(int)$e['active']) {
            fail('الموظف غير موجود أو موقوف');
        }
        return $e;
    }
    $e = $u['employee_id'] ? q_one('SELECT * FROM employees WHERE id = ?', [$u['employee_id']]) : null;
    if (!$e && $optional && can('mycustody_all')) {
        return null;
    }
    if (!$e) {
        fail('حسابك غير مرتبط ببيانات موظف. تواصل مع مسؤول العهد', 403);
    }
    if (!(int)$e['active']) {
        fail('بيانات الموظف الخاصة بك موقوفة. تواصل مع مسؤول العهد', 403);
    }
    return $e;
}

// عدد أيام الصيانة: من يوم الطلب لحد ما الجهاز رجع للموظف (أو لحد النهارده لو الطلب لسه مفتوح)
function maint_days($from, $to)
{
    return max(0, (int)round((strtotime(substr($to, 0, 10)) - strtotime(substr($from, 0, 10))) / 86400));
}

function maint_rows($where, array $params)
{
    $u = current_user();
    $me = (int)$u['id'];
    $super = can('req_admin');
    $decide = fin_can_decide();
    $mgr = can('fin_approve');
    $handle = can('maint_handle');
    return array_map(function ($r) use ($me, $super, $decide, $mgr, $handle) {
        $r['status_label'] = MAINT_STATUSES[$r['status']] ?? $r['status'];
        $open = in_array($r['status'], MAINT_OPEN, true);
        static $emp = null;
        $emp = $emp ?? array_column(q_all('SELECT id, name FROM employees'), 'name', 'id');
        $r['managers'] = array_values(array_map(function ($id) use ($emp) { return $emp[$id] ?? ''; }, pr_managers_of($r['employee_id'])));
        $r['can_approve'] = $r['status'] === 'manager' && (($mgr && pr_is_manager_of($r)) || $super);
        $r['can_decide'] = $r['status'] === 'committee' && $decide;
        $r['can_execute'] = in_array($r['status'], ['new', 'in_progress'], true) && (((int)$r['assigned_to'] === $me && can('fin_execute')) || $handle || $super);
        $r['can_cancel'] = $r['status'] === 'manager' && (int)$r['requested_by'] === $me && can('pr_cancel');
        $r['days'] = maint_days($r['created_at'], $open || !$r['closed_at'] ? now() : $r['closed_at']);
        $r['is_open'] = $open;
        // المعاد المتوقع لانتهاء الصيانة، ومتأخر لو عدّاه والطلب لسه مفتوح
        $r['expected_end'] = $r['expected_days'] ? date('Y-m-d', strtotime(substr($r['started_at'] ?: $r['created_at'], 0, 10) . ' +' . (int)$r['expected_days'] . ' days')) : null;
        $r['late'] = $open && $r['expected_end'] && today() > $r['expected_end'];
        return $r;
    }, decorate_items(q_all("SELECT m.*, i.code, i.type, i.name AS item_name, i.brand, i.model, i.serial_no, i.specs, i.linked_sim_id,
            e.name AS employee_name, e.code AS employee_code, e.department, h.name AS handled_by_name,
            mu.name AS manager_user_name, cu.name AS committee_user_name, au.name AS assigned_name, ru.name AS rejected_by_name
        FROM maintenance_requests m JOIN items i ON i.id = m.item_id JOIN employees e ON e.id = m.employee_id
        LEFT JOIN users h ON h.id = m.handled_by LEFT JOIN users mu ON mu.id = m.manager_user_id LEFT JOIN users cu ON cu.id = m.committee_user_id
        LEFT JOIN users au ON au.id = m.assigned_to LEFT JOIN users ru ON ru.id = m.rejected_by
        WHERE $where ORDER BY CASE m.status WHEN 'manager' THEN 0 WHEN 'committee' THEN 0 WHEN 'new' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END, m.id DESC LIMIT 1000", $params)));
}

// صفحة "عهدتي": بيانات الموظف، والعهدة اللي معاه دلوقتي، وطلبات الصيانة بتاعته
function my_custody()
{
    $e = portal_employee(true);
    // قائمة الموظفين لمن لديه «عرض عهدة أي موظف»
    $all = can('mycustody_all') ? q_all('SELECT id, name, code, department FROM employees WHERE active = 1 ORDER BY name') : null;
    if (!$e) {
        return ['employee' => null, 'items' => [], 'requests' => [], 'employees' => $all, 'self' => false];
    }
    $items = decorate_items(q_all("SELECT c.*, i.code, i.type, i.name AS item_name, i.status AS item_status, i.brand, i.model, i.serial_no, i.value, i.specs, i.linked_sim_id,
            ho.doc_no AS out_doc_no, ho.ack_at AS out_ack_at, ho.paper_signed_on AS out_paper_on,
            (SELECT COUNT(*) FROM maintenance_requests m WHERE m.custody_id = c.id AND m.status IN ('manager', 'committee', 'new', 'in_progress')) AS open_requests
        FROM custody c JOIN items i ON i.id = c.item_id JOIN handovers ho ON ho.id = c.out_handover_id
        WHERE c.employee_id = ? AND c.in_handover_id IS NULL ORDER BY c.assigned_at DESC, c.id DESC", [$e['id']]));
    return [
        'employee' => ['id' => (int)$e['id'], 'name' => $e['name'], 'code' => $e['code'], 'department' => $e['department'], 'job_title' => $e['job_title']],
        'employees' => $all,
        'self' => (int)$e['id'] === (int)current_user()['employee_id'],
        'items' => $items,
        'requests' => maint_rows('m.employee_id = ?', [$e['id']]),
    ];
}

function my_maintenance_add()
{
    $e = portal_employee();
    $self = (int)$e['id'] === (int)current_user()['employee_id'];
    need($self ? 'maint_request' : 'mycustody_all');
    $c = q_one('SELECT * FROM custody WHERE id = ?', [in_int('custody_id')]);
    if (!$c || (int)$c['employee_id'] !== (int)$e['id'] || $c['in_handover_id']) {
        fail($self ? 'هذا الجهاز ليس في عهدتك حاليًا، حدّث الصفحة' : 'هذا الجهاز ليس في عهدة الموظف حاليًا، حدّث الصفحة');
    }
    $problem = trim(mb_substr((string)in('problem', ''), 0, 1000));
    if (mb_strlen($problem) < 5) {
        fail('اكتب المشكلة بالتفصيل (5 أحرف على الأقل)');
    }
    if (q_val('SELECT status FROM items WHERE id = ?', [$c['item_id']]) === ST_SIGN) {
        fail($self ? 'هذا الجهاز ما زال بانتظار توقيعك على إقرار الاستلام الورقي. بعد أن يرفع مسؤول العهد الإقرار الموقّع يمكنك طلب الصيانة' : 'هذا الجهاز ما زال بانتظار توقيع الموظف على إقرار الاستلام الورقي. بعد رفع الإقرار الموقّع يمكن طلب الصيانة');
    }
    if (q_val("SELECT COUNT(*) FROM maintenance_requests WHERE custody_id = ? AND status IN ('manager', 'committee', 'new', 'in_progress')", [$c['id']])) {
        fail('يوجد طلب صيانة مفتوح لهذا الجهاز بالفعل، تابعه من تبويب «طلبات الصيانة»');
    }
    // بيروح لمديره المباشر، ولو مالوش مدير للجنة على طول
    $status = pr_managers_of($e['id']) ? 'manager' : 'committee';
    $id = insert('maintenance_requests', [
        'item_id' => $c['item_id'], 'employee_id' => $e['id'], 'custody_id' => $c['id'], 'requested_by' => current_user()['id'],
        'problem' => $problem, 'category' => in_str('category', 100) ?: null, 'status' => $status, 'created_at' => now(),
    ]);
    log_activity('طلب صيانة', 'maintenance', $id, q_val('SELECT code FROM items WHERE id = ?', [$c['item_id']]) . ' — ' . $e['name'] . ' — ' . MAINT_STATUSES[$status]);
    return my_custody();
}

// صفحة "طلبات الصيانة" لموظف الـ IT
function maint_list()
{
    need('pg_maint');
    $params = [];
    // الطلبات اللي لسه مستنية المدير أو اللجنة مابتظهرش للـ IT
    $where = ["m.status NOT IN ('manager', 'committee', 'cancelled')"];
    $st = in_str('status', 16);
    if ($st === 'open') {
        $where[] = "m.status IN ('new', 'in_progress')";
    } elseif ($st === 'closed') {
        $where[] = "m.status IN ('done', 'rejected')";
    } elseif (isset(MAINT_STATUSES[$st])) {
        $where[] = 'm.status = ?';
        $params[] = $st;
    }
    if (($cat = in_str('category', 100)) !== '') {
        $where[] = 'm.category = ?';
        $params[] = $cat;
    }
    like_filter($where, $params, 'emp', ['e.name', 'e.code']);
    like_filter($where, $params, 'code', ['i.code']);
    like_filter($where, $params, 'serial', ['i.serial_no']);
    $rows = maint_rows(implode(' AND ', $where), $params);
    if (in('late') === '1') {
        $rows = array_values(array_filter($rows, function ($r) {
            return $r['late'];
        }));
    }
    // طلبات الشراء (قطع الغيار) المرتبطة بكل طلب صيانة
    $prs = pr_by_maint(array_column($rows, 'id'));
    foreach ($rows as &$r) {
        $r['purchases'] = $prs[(int)$r['id']] ?? [];
    }
    unset($r);
    return $rows;
}

// إجراءات موظف الـ IT على الطلب: diagnose (تحديد العطل والمدة) / finish (تم إنهاء الصيانة وتسليم الجهاز) / reject (رفض)
function maint_update()
{
    $m = q_one('SELECT * FROM maintenance_requests WHERE id = ?', [in_int('id')]);
    // صلاحية «معالجة طلبات الصيانة»، أو المنفّذ اللي اللجنة أسندت له الطلب
    if (!$m || (int)$m['assigned_to'] !== (int)current_user()['id'] || !can('fin_execute')) {
        need('maint_handle');
    }
    if (!$m) {
        fail('الطلب غير موجود', 404);
    }
    if (!in_array($m['status'], ['new', 'in_progress'], true)) {
        fail('أُغلق هذا الطلب بالفعل');
    }
    $op = in_str('op', 16);
    $response = trim(mb_substr((string)in('response', ''), 0, 1000));
    $code = q_val('SELECT code FROM items WHERE id = ?', [$m['item_id']]);
    $row = ['handled_by' => current_user()['id'], 'updated_at' => now(), 'response' => $response !== '' ? $response : $m['response']];
    // حالة العهدة: بتبقى "جاري الصيانة" لما الـ IT يبدأ، وترجع "في الخدمة" لما الطلب يتقفل
    $active = (bool)q_val('SELECT id FROM custody WHERE id = ? AND in_handover_id IS NULL', [$m['custody_id']]);
    $itemStatus = q_val('SELECT status FROM items WHERE id = ?', [$m['item_id']]);
    $back = function () use ($m, $active, $itemStatus) {
        if ($active && $itemStatus === ST_MAINT) {
            update('items', $m['item_id'], ['status' => ST_SERVICE]);
        }
    };
    if ($op === 'diagnose') {
        $fault = trim(mb_substr((string)in('fault', ''), 0, 1000));
        $days = in_int('expected_days');
        if (mb_strlen($fault) < 3) {
            fail('اكتب العطل');
        }
        if (!$days || $days < 1 || $days > 365) {
            fail('مدة الصيانة المتوقعة من 1 إلى 365 يومًا');
        }
        if (!$active) {
            fail('أُرجع هذا الجهاز من الموظف، ولا يمكن بدء صيانته من هذا الطلب. ارفض الطلب');
        }
        $row += ['fault' => $fault, 'expected_days' => $days, 'status' => 'in_progress', 'started_at' => $m['started_at'] ?: now()];
        update('maintenance_requests', $m['id'], $row);
        if ($itemStatus === ST_SERVICE) {
            update('items', $m['item_id'], ['status' => ST_MAINT]);
        }
        log_activity('تحديد عطل الصيانة', 'maintenance', $m['id'], $code . ' — ' . $fault . ' — ' . $days . ' يوم');
    } elseif ($op === 'finish') {
        if (!$m['fault'] && trim((string)in('fault', '')) === '') {
            fail('حدد العطل أولًا قبل إنهاء الصيانة');
        }
        if (trim((string)in('fault', '')) !== '') {
            $row['fault'] = trim(mb_substr((string)in('fault', ''), 0, 1000));
        }
        $row += ['status' => 'done', 'closed_at' => now(), 'started_at' => $m['started_at'] ?: now()];
        update('maintenance_requests', $m['id'], $row);
        $back();
        log_activity('إنهاء الصيانة', 'maintenance', $m['id'], $code . ' — ' . maint_days($m['created_at'], now()) . ' يوم');
    } elseif ($op === 'reject') {
        if ($response === '') {
            fail('اكتب سبب رفض الطلب ليصل إلى الموظف');
        }
        $row += ['status' => 'rejected', 'closed_at' => now()];
        update('maintenance_requests', $m['id'], $row);
        $back();
        log_activity('رفض طلب صيانة', 'maintenance', $m['id'], $code . ' — ' . $response);
    } else {
        fail('إجراء غير معروف');
    }
    return ['ok' => true];
}

// جهاز طلب صيانة يراه المستخدم في «الطلبات» (نفس نطاق maint_review_list، أو صاحب الطلب أو منفّذه):
// يرجع [الموظف صاحب العهدة] لفتح تفاصيل الجهاز من الطلب، أو [] لو مش ظاهر له
function maint_item_scope($maintId, $itemId)
{
    if (!$maintId || !can('pg_purchases')) {
        return [];
    }
    $m = q_one('SELECT employee_id, assigned_to, requested_by FROM maintenance_requests WHERE id = ? AND item_id = ?', [$maintId, $itemId]);
    if (!$m) {
        return [];
    }
    $me = (int)current_user()['id'];
    $ids = pr_scope_ids();
    $ok = $ids === null || in_array((int)$m['employee_id'], $ids, true) || (int)$m['assigned_to'] === $me || (int)$m['requested_by'] === $me;
    return $ok ? [(int)$m['employee_id']] : [];
}

// «مراجعة طلبات الفريق» في تبويب الصيانة: المدير طلبات اللي تحته، واللجنة (ومشاهدة كل الطلبات) الكل، والمنفّذ اللي اتسندت له
function maint_review_list()
{
    need('pg_purchases');
    $u = current_user();
    $params = [];
    $where = ['1=1'];
    $ids = pr_scope_ids();
    if ($ids !== null) {
        $where[] = '(m.assigned_to = ?' . ($ids ? ' OR m.employee_id IN (' . implode(',', $ids) . ')' : '') . ')';
        $params[] = $u['id'];
    }
    // طلبات غيري بس (طلباتي في الجزء اللي فوق)، ومدير النظام بيشوف طلباته كمان علشان يمشّيها في الدورة
    if (!can('req_admin')) {
        $where[] = '(m.requested_by IS NULL OR m.requested_by <> ?)';
        $params[] = $u['id'];
    }
    $st = in_str('status', 16);
    if ($st === 'pending') {
        $where[] = "m.status IN ('manager', 'committee')";
    } elseif ($st === 'open') {
        $where[] = "m.status IN ('manager', 'committee', 'new', 'in_progress')";
    } elseif ($st === 'work') {
        $where[] = "m.status IN ('new', 'in_progress')";
    } elseif (in_array($st, ['manager', 'committee', 'new', 'in_progress', 'done', 'rejected', 'cancelled'], true)) {
        $where[] = 'm.status = ?';
        $params[] = $st;
    }
    if (($cat = in_str('category', 100)) !== '') {
        $where[] = 'm.category = ?';
        $params[] = $cat;
    }
    like_filter($where, $params, 'emp', ['e.name', 'e.code']);
    like_filter($where, $params, 'code', ['i.code']);
    $rows = maint_rows(implode(' AND ', $where), $params);
    if (in_str('mine', 4) === 'appr') {
        $rows = array_values(array_filter($rows, function ($r) { return $r['can_approve'] || $r['can_decide'] || ($r['can_execute'] && ((int)$r['assigned_to'] === (int)current_user()['id'] || can('req_admin'))); }));
    }
    return $rows;
}

// إجراءات الدورة على طلب الصيانة: approve (المدير) / decide (عضو اللجنة: موافقة + منفّذ، أو رفض) / reject (المدير) / done (المنفّذ: تم التنفيذ)
function maint_review()
{
    need('pg_purchases');
    $rows = maint_rows('m.id = ?', [in_int('id')]);
    if (!$rows) {
        fail('الطلب غير موجود', 404);
    }
    $m = $rows[0];
    $u = current_user();
    $op = in_str('op', 16);
    $note = trim(mb_substr((string)in('note', ''), 0, 1000));
    $row = ['updated_at' => now()];
    $active = (bool)q_val('SELECT id FROM custody WHERE id = ? AND in_handover_id IS NULL', [$m['custody_id']]);
    if ($op === 'approve') {
        if (!$m['can_approve']) {
            fail('لا يمكنك الموافقة على هذا الطلب');
        }
        $row += ['status' => 'committee', 'manager_user_id' => $u['id'], 'manager_at' => now(), 'manager_note' => $note];
        $msg = 'موافقة المدير على طلب صيانة';
    } elseif ($op === 'decide' && in_str('decision', 16) === 'approve') {
        if (!$m['can_decide']) {
            fail('لا يمكنك اتخاذ قرار اللجنة في هذا الطلب');
        }
        if (!$active) {
            fail('أُرجع هذا الجهاز من الموظف، ارفض الطلب');
        }
        $a = fin_read_assignee();
        $row += ['status' => 'new', 'committee_user_id' => $u['id'], 'committee_at' => now(), 'committee_note' => $note, 'assigned_to' => $a];
        $msg = 'موافقة اللجنة على طلب صيانة وإسناده إلى ' . q_val('SELECT name FROM users WHERE id = ?', [$a]);
    } elseif ($op === 'reject' || $op === 'decide') {
        if (!$m['can_approve'] && !$m['can_decide']) {
            fail('لا يمكنك رفض هذا الطلب');
        }
        if (mb_strlen($note) < 3) {
            fail('اكتب سبب الرفض');
        }
        if ($m['can_decide']) {
            $row += ['committee_user_id' => $u['id'], 'committee_at' => now(), 'committee_note' => $note];
        }
        $row += ['status' => 'rejected', 'response' => $note, 'rejected_by' => $u['id'], 'rejected_stage' => $m['status'], 'closed_at' => now()];
        $msg = 'رفض طلب صيانة';
    } elseif ($op === 'cancel') {
        if (!$m['can_cancel']) {
            fail($m['status'] === 'manager' ? 'لا يمكنك إلغاء هذا الطلب: الإلغاء لصاحب الطلب ممن لديه صلاحية «إلغاء طلبه قبل موافقة المدير»' : 'لا يمكن إلغاء الطلب بعد موافقة المدير');
        }
        $row += ['status' => 'cancelled', 'closed_at' => now()] + ($note !== '' ? ['response' => $note] : []);
        $msg = 'إلغاء طلب صيانة';
    } elseif ($op === 'done') {
        if (!$m['can_execute']) {
            fail('لا يمكنك تنفيذ هذا الطلب');
        }
        $row += ['status' => 'done', 'handled_by' => $u['id'], 'response' => $note !== '' ? $note : $m['response'], 'closed_at' => now(), 'started_at' => $m['started_at'] ?: now()];
        if ($active && q_val('SELECT status FROM items WHERE id = ?', [$m['item_id']]) === ST_MAINT) {
            update('items', $m['item_id'], ['status' => ST_SERVICE]);
        }
        $msg = 'تنفيذ طلب صيانة';
    } else {
        fail('إجراء غير معروف');
    }
    update('maintenance_requests', $m['id'], $row);
    log_activity($msg, 'maintenance', $m['id'], $m['code'] . ' — ' . $m['employee_name'] . ($note !== '' ? ' — ' . $note : ''));
    return ['ok' => true, 'status' => $row['status']];
}
