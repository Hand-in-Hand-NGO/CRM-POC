<?php
// بوابة الموظف "عهدتي": الموظف بيشوف العهدة اللي معاه بس، وبيطلب صيانة لجهاز منها.
// وطلبات الصيانة بتوصل لمسؤول العهد في صفحة "طلبات الصيانة".

// الموظف المربوط بالحساب الحالي (صفحة «عهدتي» أو «طلب صيانة» من صفحة الطلبات، والموظف نشط)
function portal_employee()
{
    need_any(['pg_mycustody', 'maint_request']);
    $u = current_user();
    $e = $u['employee_id'] ? q_one('SELECT * FROM employees WHERE id = ?', [$u['employee_id']]) : null;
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
    return array_map(function ($r) {
        $r['status_label'] = MAINT_STATUSES[$r['status']] ?? $r['status'];
        $open = in_array($r['status'], ['new', 'in_progress'], true);
        $r['days'] = maint_days($r['created_at'], $open || !$r['closed_at'] ? now() : $r['closed_at']);
        $r['is_open'] = $open;
        // المعاد المتوقع لانتهاء الصيانة، ومتأخر لو عدّاه والطلب لسه مفتوح
        $r['expected_end'] = $r['expected_days'] ? date('Y-m-d', strtotime(substr($r['started_at'] ?: $r['created_at'], 0, 10) . ' +' . (int)$r['expected_days'] . ' days')) : null;
        $r['late'] = $open && $r['expected_end'] && today() > $r['expected_end'];
        return $r;
    }, decorate_items(q_all("SELECT m.*, i.code, i.type, i.name AS item_name, i.brand, i.model, i.serial_no, i.specs, i.linked_sim_id,
            e.name AS employee_name, e.code AS employee_code, e.department, h.name AS handled_by_name
        FROM maintenance_requests m JOIN items i ON i.id = m.item_id JOIN employees e ON e.id = m.employee_id
        LEFT JOIN users h ON h.id = m.handled_by
        WHERE $where ORDER BY CASE m.status WHEN 'new' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, m.id DESC LIMIT 1000", $params)));
}

// صفحة "عهدتي": بيانات الموظف، والعهدة اللي معاه دلوقتي، وطلبات الصيانة بتاعته
function my_custody()
{
    $e = portal_employee();
    $items = decorate_items(q_all("SELECT c.*, i.code, i.type, i.name AS item_name, i.status AS item_status, i.brand, i.model, i.serial_no, i.value, i.specs, i.linked_sim_id,
            ho.doc_no AS out_doc_no, ho.ack_at AS out_ack_at, ho.paper_signed_on AS out_paper_on,
            (SELECT COUNT(*) FROM maintenance_requests m WHERE m.custody_id = c.id AND m.status IN ('new', 'in_progress')) AS open_requests
        FROM custody c JOIN items i ON i.id = c.item_id JOIN handovers ho ON ho.id = c.out_handover_id
        WHERE c.employee_id = ? AND c.in_handover_id IS NULL ORDER BY c.assigned_at DESC, c.id DESC", [$e['id']]));
    return [
        'employee' => ['name' => $e['name'], 'code' => $e['code'], 'department' => $e['department'], 'job_title' => $e['job_title']],
        'items' => $items,
        'requests' => maint_rows('m.employee_id = ?', [$e['id']]),
    ];
}

function my_maintenance_add()
{
    need('maint_request');
    $e = portal_employee();
    $c = q_one('SELECT * FROM custody WHERE id = ?', [in_int('custody_id')]);
    if (!$c || (int)$c['employee_id'] !== (int)$e['id'] || $c['in_handover_id']) {
        fail('هذا الجهاز ليس في عهدتك حاليًا، حدّث الصفحة');
    }
    $problem = trim(mb_substr((string)in('problem', ''), 0, 1000));
    if (mb_strlen($problem) < 5) {
        fail('اكتب المشكلة بالتفصيل (5 أحرف على الأقل)');
    }
    if (q_val('SELECT status FROM items WHERE id = ?', [$c['item_id']]) === ST_SIGN) {
        fail('هذا الجهاز ما زال بانتظار توقيعك على إقرار الاستلام الورقي. بعد أن يرفع مسؤول العهد الإقرار الموقّع يمكنك طلب الصيانة');
    }
    if (q_val("SELECT COUNT(*) FROM maintenance_requests WHERE custody_id = ? AND status IN ('new', 'in_progress')", [$c['id']])) {
        fail('يوجد طلب صيانة مفتوح لهذا الجهاز بالفعل، انتظر رد مسؤول العهد');
    }
    $id = insert('maintenance_requests', [
        'item_id' => $c['item_id'], 'employee_id' => $e['id'], 'custody_id' => $c['id'], 'requested_by' => current_user()['id'],
        'problem' => $problem, 'category' => in_str('category', 100) ?: null, 'status' => 'new', 'created_at' => now(),
    ]);
    log_activity('طلب صيانة', 'maintenance', $id, q_val('SELECT code FROM items WHERE id = ?', [$c['item_id']]) . ' — ' . $e['name']);
    return my_custody();
}

// صفحة "طلبات الصيانة" لموظف الـ IT
function maint_list()
{
    need('pg_maint');
    $params = [];
    $where = ['1=1'];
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
    need('maint_handle');
    $m = q_one('SELECT * FROM maintenance_requests WHERE id = ?', [in_int('id')]);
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
