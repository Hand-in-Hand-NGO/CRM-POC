<?php
// بوابة الموظف "عهدتي": الموظف بيشوف العهدة اللي معاه بس، وبيطلب صيانة لجهاز منها.
// وطلبات الصيانة بتوصل لمسؤول العهد في صفحة "طلبات الصيانة".

// الموظف المربوط بالحساب الحالي (لازم يكون معاه صلاحية "عهدتي" والموظف نشط)
function portal_employee()
{
    need('self');
    $u = current_user();
    $e = $u['employee_id'] ? q_one('SELECT * FROM employees WHERE id = ?', [$u['employee_id']]) : null;
    if (!$e) {
        fail('حسابك مش مربوط ببيانات موظف. تواصل مع مسؤول العهد', 403);
    }
    if (!(int)$e['active']) {
        fail('بيانات الموظف بتاعتك موقوفة. تواصل مع مسؤول العهد', 403);
    }
    return $e;
}

function maint_rows($where, array $params)
{
    return array_map(function ($r) {
        $r['status_label'] = MAINT_STATUSES[$r['status']] ?? $r['status'];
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
    $items = decorate_items(q_all("SELECT c.*, i.code, i.type, i.name AS item_name, i.brand, i.model, i.serial_no, i.value, i.specs, i.linked_sim_id,
            ho.doc_no AS out_doc_no, ho.ack_at AS out_ack_at, ho.paper_signed_on AS out_paper_on, ho.token AS out_token,
            (SELECT COUNT(*) FROM maintenance_requests m WHERE m.custody_id = c.id AND m.status IN ('new', 'in_progress')) AS open_requests
        FROM custody c JOIN items i ON i.id = c.item_id JOIN handovers ho ON ho.id = c.out_handover_id
        WHERE c.employee_id = ? AND c.in_handover_id IS NULL ORDER BY c.assigned_at DESC, c.id DESC", [$e['id']]));
    foreach ($items as &$it) {
        // رابط التوقيع للسند اللي لسه مستني توقيعه بس (السند بتاع الموظف نفسه)
        $it['sign_url'] = !$it['out_ack_at'] && !$it['out_paper_on'] ? sign_url($it['out_token']) : null;
        unset($it['out_token']);
    }
    unset($it);
    return [
        'employee' => ['name' => $e['name'], 'code' => $e['code'], 'department' => $e['department'], 'job_title' => $e['job_title']],
        'items' => $items,
        'requests' => maint_rows('m.employee_id = ?', [$e['id']]),
        'priorities' => ['عادي', 'عاجل'],
    ];
}

function my_maintenance_add()
{
    $e = portal_employee();
    $c = q_one('SELECT * FROM custody WHERE id = ?', [in_int('custody_id')]);
    if (!$c || (int)$c['employee_id'] !== (int)$e['id'] || $c['in_handover_id']) {
        fail('الجهاز ده مش في عهدتك دلوقتي، حدّث الصفحة');
    }
    $problem = trim(mb_substr((string)in('problem', ''), 0, 1000));
    if (mb_strlen($problem) < 5) {
        fail('اكتب المشكلة بالتفصيل (5 حروف على الأقل)');
    }
    $priority = in_str('priority', 16) === 'عاجل' ? 'عاجل' : 'عادي';
    if (q_val("SELECT COUNT(*) FROM maintenance_requests WHERE custody_id = ? AND status IN ('new', 'in_progress')", [$c['id']])) {
        fail('فيه طلب صيانة مفتوح للجهاز ده بالفعل، استنى رد مسؤول العهد');
    }
    $id = insert('maintenance_requests', [
        'item_id' => $c['item_id'], 'employee_id' => $e['id'], 'custody_id' => $c['id'], 'requested_by' => current_user()['id'],
        'problem' => $problem, 'priority' => $priority, 'status' => 'new', 'created_at' => now(),
    ]);
    log_activity('طلب صيانة', 'maintenance', $id, q_val('SELECT code FROM items WHERE id = ?', [$c['item_id']]) . ' — ' . $e['name'] . ($priority === 'عاجل' ? ' (عاجل)' : ''));
    return my_custody();
}

// صفحة "طلبات الصيانة" لمسؤول العهد
function maint_list()
{
    need('view');
    $params = [];
    $where = ['1=1'];
    $st = in_str('status', 16);
    if ($st === 'open') {
        $where[] = "m.status IN ('new', 'in_progress')";
    } elseif (isset(MAINT_STATUSES[$st])) {
        $where[] = 'm.status = ?';
        $params[] = $st;
    }
    if (in_str('priority', 16) === 'عاجل') {
        $where[] = "m.priority = 'عاجل'";
    }
    like_filter($where, $params, 'emp', ['e.name', 'e.code']);
    like_filter($where, $params, 'code', ['i.code']);
    like_filter($where, $params, 'serial', ['i.serial_no']);
    return maint_rows(implode(' AND ', $where), $params);
}

function maint_update()
{
    need('edit');
    $m = q_one('SELECT * FROM maintenance_requests WHERE id = ?', [in_int('id')]);
    if (!$m) {
        fail('الطلب غير موجود', 404);
    }
    $status = in_str('status', 16);
    if (!isset(MAINT_STATUSES[$status])) {
        fail('اختار حالة الطلب');
    }
    $response = trim(mb_substr((string)in('response', ''), 0, 1000));
    if ($status === 'rejected' && $response === '') {
        fail('اكتب سبب رفض الطلب علشان يوصل للموظف');
    }
    $closed = in_array($status, ['done', 'rejected'], true);
    update('maintenance_requests', $m['id'], [
        'status' => $status, 'response' => $response, 'handled_by' => current_user()['id'], 'updated_at' => now(),
        'closed_at' => $closed ? ($m['closed_at'] ?: now()) : null,
    ]);
    log_activity('تحديث طلب صيانة', 'maintenance', $m['id'], q_val('SELECT code FROM items WHERE id = ?', [$m['item_id']]) . ' — ' . MAINT_STATUSES[$status]);
    return ['ok' => true];
}
