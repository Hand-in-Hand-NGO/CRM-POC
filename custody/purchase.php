<?php
// نظام المشتريات والمصروفات: نوعين من الطلبات بنفس الدورة
//   purchase = طلب شراء (PR)، و expense = استرداد مصروفات (EC: موظف دفع حاجة من جيبه وعايز فلوسه)
// الدورة (وطلب الصيانة كمان نفسها): مقدم الطلب ← مديره المباشر يوافق (صلاحية «موافقة المدير المباشر») ← اللجنة:
//   عضو واحد من أعضائها (بالاسم في «إعدادات الطلبات») يوافق أو يرفض بملاحظاته، ولو وافق يسند الطلب لمنفّذ من «منفذو الطلبات»
//   ← المنفّذ يسجّل «تم التنفيذ». وأي رفض بيقفل الطلب.
// الرؤية: كل واحد طلباته، والمدير طلبات اللي تحته، وأعضاء اللجنة واللي معاه «مشاهدة كل الطلبات» الكل، والمنفّذ اللي اتسندت له.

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

// أعضاء اللجنة ومنفذو الطلبات (أرقام مستخدمين نشطين)
function fin_people()
{
    static $p = null;
    if ($p === null) {
        $v = json_decode((string)q_val("SELECT v FROM meta WHERE k = 'fin_people'"), true) ?: [];
        $active = array_map('intval', array_column(q_all('SELECT id FROM users WHERE active = 1'), 'id'));
        $p = [];
        foreach (['committee', 'executors'] as $k) {
            $p[$k] = array_values(array_intersect(array_map('intval', (array)($v[$k] ?? [])), $active));
        }
    }
    return $p;
}

function meta_put($k, $v)
{
    if (!q('UPDATE meta SET v = ? WHERE k = ?', [$v, $k])->rowCount() && !q_val('SELECT COUNT(*) FROM meta WHERE k = ?', [$k])) {
        q('INSERT INTO meta (k, v) VALUES (?, ?)', [$k, $v]);
    }
}

// صفحة «إعدادات الطلبات»: القوائم + أعضاء اللجنة ومنفذو الطلبات + المستخدمين النشطين للاختيار منهم
function fin_settings()
{
    need('pg_finsettings');
    return ['lists' => fin_lists(), 'people' => fin_people(), 'users' => q_all('SELECT id, name, username FROM users WHERE active = 1 ORDER BY name')];
}

function fin_lists_save()
{
    need('pg_finsettings');
    $people = [];
    $valid = array_map('intval', array_column(q_all('SELECT id FROM users WHERE active = 1'), 'id'));
    foreach (['committee', 'executors'] as $k) {
        $people[$k] = array_values(array_unique(array_intersect(array_map('intval', (array)in($k, [])), $valid)));
    }
    meta_put('fin_people', json_encode($people));
    $names = array_column(q_all('SELECT id, name FROM users'), 'name', 'id');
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
    meta_put('fin_lists', json_encode($out, JSON_UNESCAPED_UNICODE));
    $nm = function ($ids) use ($names) { return implode('، ', array_map(function ($id) use ($names) { return $names[$id] ?? ''; }, $ids)) ?: '—'; };
    log_activity('تعديل إعدادات الطلبات', null, null, 'اللجنة: ' . $nm($people['committee']) . ' — المنفذون: ' . $nm($people['executors']) . ' — ' .
        implode('، ', array_map(function ($k) use ($out) { return FIN_LISTS[$k]['label'] . ' (' . count($out[$k]) . ')'; }, array_keys($out))));
    return ['ok' => true];
}

// صفحات «الطلبات» الأربع (أي واحدة منهم بتسمح بقراءة الطلبات اللي في نطاق الصفحة)
const FIN_PAGES = ['pg_req_mine', 'pg_req_team', 'pg_req_committee', 'pg_req_exec'];
const REQ_NO_EMP_MSG = 'حسابك غير مرتبط ببيانات موظف نشط، لذلك لا يمكن تقديم طلبات حتى يربطه الـ HR من صفحة المستخدمين';
const REQ_VIEWS = ['mine' => 'pg_req_mine', 'team' => 'pg_req_team', 'committee' => 'pg_req_committee', 'exec' => 'pg_req_exec'];
// صفحة القائمة المطلوبة (view) وصلاحيتها
function req_view()
{
    $v = in_str('view', 16);
    if (!isset(REQ_VIEWS[$v])) {
        fail('صفحة غير معروفة');
    }
    need(REQ_VIEWS[$v]);
    return $v;
}
// الطلب وصل للجنة (بانتظار قرارها، أو قررت فيه): بيظهر في صفحة «اللجنة»
function req_reached_committee(array $r)
{
    return $r['status'] === 'committee' || !empty($r['committee_at']) || ($r['rejected_stage'] ?? '') === 'committee';
}
const PR_STATUSES = [
    'manager' => 'بانتظار موافقة المدير',
    'committee' => 'بانتظار موافقة اللجنة',
    'exec' => 'بانتظار التنفيذ',
    'done' => 'تم التنفيذ',
    'rejected' => 'مرفوض',
    'cancelled' => 'ملغى',
];
function pr_status_label($kind, $st)
{
    return PR_STATUSES[$st] ?? $st;
}

function fin_members()
{
    return fin_people()['committee'];
}

function fin_executors()
{
    return fin_people()['executors'];
}

function fin_is_member()
{
    return in_array((int)current_user()['id'], fin_members(), true);
}

// منفّذ = في قائمة «منفذو الطلبات» ومعاه صلاحية «تم التنفيذ»
function fin_is_executor()
{
    return in_array((int)current_user()['id'], fin_executors(), true) && can('fin_execute');
}

// قرار اللجنة: عضو في اللجنة ومعاه صلاحية «قرار اللجنة» (ومدير النظام دايمًا)
function fin_can_decide()
{
    return can('req_admin') || (fin_is_member() && can('fin_decide'));
}

// بيانات المستخدم في النظام ده (بتروح للواجهة مع auth.me): هل هو عضو لجنة / منفّذ، وأسماء الأعضاء والمنفذين
function fin_me()
{
    if (!current_user()) {
        return null;
    }
    $names = array_column(q_all('SELECT id, name FROM users'), 'name', 'id');
    $list = function ($ids) use ($names) { return array_map(function ($id) use ($names) { return ['id' => $id, 'name' => $names[$id] ?? '']; }, $ids); };
    $team = (bool)manager_dept_ids();
    return ['member' => fin_is_member(), 'decide' => fin_can_decide(), 'executor' => fin_is_executor(), 'manager' => $team && can('fin_approve'),
        'reviewer' => fin_can_decide() || fin_is_executor() || can('fin_all') || ($team && can('fin_approve')),
        'members' => array_column($list(fin_members()), 'name'), 'committee' => $list(fin_members()), 'executors' => $list(fin_executors())];
}

// بيشوف كل طلبات الفريق؟ («مشاهدة كل الطلبات»)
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
    return $employeeId ? (hr_request_manager_sets()[(int)$employeeId]['ids'] ?? []) : [];
}

// أول حالة للطلب: عند المدير، ولو إدارته (أو الإدارة اللي فوقه لو هو مدير) مالهاش مدير الطلب بيقف عندها ومابيطلعش لفوق.
// للجنة على طول بس لمدير أعلى الشجرة (مالوش إدارة فوقه)
function req_first_status($employeeId)
{
    $s = hr_request_manager_sets()[(int)$employeeId] ?? null;
    return $s && !$s['ids'] && $s['dept'] === 0 ? pr_after_manager() : 'manager';
}

// الموظفين (المديرين) اللي ليهم حساب مستخدم مفعّل يقدر يوافق كمدير: «موافقة / رفض كمدير مباشر» + صفحة «طلبات الفريق»
function req_approver_emps()
{
    static $set = null;
    if ($set === null) {
        $set = [];
        foreach (q_all('SELECT employee_id, perms FROM users WHERE active = 1 AND employee_id IS NOT NULL') as $u) {
            $p = user_perms($u);
            if (in_array('fin_approve', $p, true) && in_array('pg_req_team', $p, true)) {
                $set[(int)$u['employee_id']] = true;
            }
        }
    }
    return $set;
}

// الطلب متوقف عند المدير: مديره في الشجرة مالوش حساب مستخدم مربوط ومفعّل بصلاحية الموافقة (الطلب مابيطلعش لمدير أعلى)
function req_manager_blocked($employeeId)
{
    $set = req_approver_emps();
    foreach (pr_managers_of($employeeId) as $id) {
        if (isset($set[$id])) {
            return false;
        }
    }
    return true;
}

// إلغاء صاحب الطلب: قبل موافقة المدير، ولو الطلب راح للجنة على طول (مالوش مدير) قبل قرار اللجنة
function req_can_cancel(array $r)
{
    return $r['status'] === 'manager' || ($r['status'] === 'committee' && empty($r['manager_at']));
}

function pr_is_manager_of(array $r)
{
    $me = (int)(current_user()['employee_id'] ?? 0);
    return $me && in_array($me, pr_managers_of($r['employee_id']), true);
}

// مين يشوف الطلب: صاحبه، والمنفّذ المسند إليه، وطلبات الفريق (للمدير في نطاقه)، واللجنة (اللي وصل لها)، وصفحة التنفيذ (بتبويب نوعه)
function pr_can_see(array $r)
{
    $me = (int)current_user()['id'];
    if ((int)$r['user_id'] === $me || (int)($r['assigned_to'] ?? 0) === $me || can('fin_all')) {
        return true;
    }
    if (can('pg_req_team')) {
        $ids = pr_scope_ids();
        if ($ids === null || ($r['employee_id'] && in_array((int)$r['employee_id'], $ids, true))) {
            return true;
        }
    }
    if (can('pg_req_committee') && req_reached_committee($r)) {
        return true;
    }
    return can('pg_req_exec') && can('req_admin') && can('exec_' . $r['kind']) && in_array($r['status'], ['exec', 'done'], true);
}

function pr_rows($where = '1=1', array $params = [])
{
    $rows = q_all("SELECT r.*, e.name AS employee_name, e.code AS employee_code, e.department, e.job_title, u.name AS user_name,
            mu.name AS manager_user_name, du.name AS done_by_name, ru.name AS rejected_by_name, cu.name AS committee_user_name, au.name AS assigned_name,
            i.code AS maint_item_code, i.name AS maint_item_name
        FROM purchase_requests r
        LEFT JOIN employees e ON e.id = r.employee_id
        LEFT JOIN users u ON u.id = r.user_id
        LEFT JOIN users mu ON mu.id = r.manager_user_id
        LEFT JOIN users du ON du.id = r.done_by
        LEFT JOIN users ru ON ru.id = r.rejected_by
        LEFT JOIN users cu ON cu.id = r.committee_user_id
        LEFT JOIN users au ON au.id = r.assigned_to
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
        $items[(int)$it['request_id']][] = ['id' => (int)$it['id'], 'description' => $it['description'], 'qty' => (float)$it['qty'], 'unit' => $it['unit'],
            'est_price' => $it['est_price'] !== null ? (float)$it['est_price'] : null, 'spent_on' => $it['spent_on'], 'notes' => $it['notes']];
    }
    $files = [];
    foreach (q_all("SELECT f.*, u.name AS uploaded_by_name FROM purchase_request_files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.request_id IN ($ph) ORDER BY f.id", $ids) as $f) {
        $files[(int)$f['request_id']][] = ['id' => (int)$f['id'], 'item_id' => $f['item_id'] ? (int)$f['item_id'] : null, 'file_name' => $f['file_name'], 'mime' => $f['mime'], 'size' => (int)$f['size'],
            'uploaded_by' => (int)$f['uploaded_by'], 'uploaded_by_name' => $f['uploaded_by_name'], 'uploaded_at' => $f['uploaded_at']];
    }
    $mgrNames = array_column(q_all('SELECT id, name FROM employees'), 'name', 'id');
    $me = (int)current_user()['id'];
    $super = can('req_admin');
    // كل إجراء محتاج صلاحيته + صلاحية الصفحة اللي بيتعمل منها
    $team = can('pg_req_team');
    $decide = fin_can_decide() && can('pg_req_committee');
    $executor = fin_is_executor();
    $execPage = can('pg_req_exec');
    $minePage = can('pg_req_mine');
    return array_map(function ($r) use ($items, $files, $mgrNames, $me, $super, $team, $decide, $executor, $execPage, $minePage) {
        $r['items'] = $items[(int)$r['id']] ?? [];
        $r['files'] = $files[(int)$r['id']] ?? [];
        $r['total'] = array_sum(array_map(function ($i) { return $i['est_price'] === null ? 0 : $i['qty'] * $i['est_price']; }, $r['items']));
        $r['kind_label'] = PR_KINDS[$r['kind']] ?? $r['kind'];
        $r['status_label'] = pr_status_label($r['kind'], $r['status']);
        $r['managers'] = array_values(array_map(function ($id) use ($mgrNames) { return $mgrNames[$id] ?? ''; }, pr_managers_of($r['employee_id'])));
        $mine = (int)$r['user_id'] === $me;
        $r['can_approve'] = $r['status'] === 'manager' && $team && ((can('fin_approve') && pr_is_manager_of($r)) || $super);
        $r['can_decide'] = $r['status'] === 'committee' && $decide;
        // التنفيذ: المنفّذ اللي اتسند له (والطلبات القديمة اللي مالهاش منفّذ: أي منفّذ)، ومدير النظام
        $r['can_execute'] = $r['status'] === 'exec' && $execPage && can('exec_' . $r['kind']) && ((((int)$r['assigned_to'] === $me && can('fin_execute')) || (!$r['assigned_to'] && $executor)) || $super);
        $r['can_cancel'] = $mine && $minePage && req_can_cancel($r) && can('pr_cancel');
        $r['approval_blocked'] = $r['status'] === 'manager' && req_manager_blocked($r['employee_id']);
        // المرفقات (الفواتير غير إلزامية): المنفّذ المسند إليه (ومن له «التصرف في أي طلب») يرفع فواتير الشراء أثناء التنفيذ
        // ويحذف ما رفعه قبل «تم التنفيذ». وصاحب الطلب يضيف طالما الطلب مفتوح، ويحذف ما رفعه قبل أي موافقة
        $owner = $mine && $minePage && in_array($r['status'], PR_FILE_OPEN, true) && can('pr_attach');
        $r['can_attach'] = $owner || $r['can_execute'];
        $r['can_unattach'] = ($owner && !$r['manager_at'] && !$r['committee_at']) || $r['can_execute'];
        return $r;
    }, $rows);
}

// فلاتر الموظف والإدارة في قوائم «الطلبات» ($col = عمود الموظف). النطاق نفسه بيتطبق قبلها، فالفلتر بيضيّق بس
function req_emp_filters(array &$where, array &$params, $col)
{
    if ($id = in_int('emp_id')) {
        $where[] = "$col = ?";
        $params[] = $id;
    }
    if ($d = in_int('dept_id')) {
        $where[] = "$col IN (SELECT id FROM employees WHERE dept_id IN (" . implode(',', array_map('intval', hr_subtree($d))) . '))';
    }
}

// اختيارات قوائم الفلاتر في صفحات «الطلبات» حسب الصفحة (view):
// طلبات الفريق = نطاق المدير (نفسه واللي تحته في الهيكل، و«مشاهدة كل الطلبات» = الكل)، واللجنة والتنفيذ = كل الموظفين
// (القائمة نفسها مقيّدة بالصفحة، فاختيار موظف مش ظاهر في الصفحة مابيعرضش حاجة)
function fin_filter_options()
{
    $view = req_view();
    $ids = $view === 'team' ? pr_scope_ids() : ($view === 'mine' ? [(int)current_user()['employee_id']] : null);
    $emps = q_all('SELECT id, name, code, dept_id, active FROM employees ORDER BY active DESC, name');
    $all = q_all('SELECT id, name, parent_id FROM departments');
    $paths = hrx_dept_paths($all);
    if ($ids === null) {
        $deptIds = array_keys($paths);
    } else {
        $set = array_flip($ids);
        $emps = array_values(array_filter($emps, function ($e) use ($set) { return isset($set[(int)$e['id']]); }));
        $deptIds = $view === 'team' ? manager_dept_ids() : [];
    }
    $depts = [];
    foreach ($deptIds as $d) {
        if (isset($paths[$d])) {
            $depts[] = ['id' => (int)$d, 'name' => $paths[$d]];
        }
    }
    usort($depts, function ($a, $b) { return strcmp($a['name'], $b['name']); });
    return ['employees' => array_map(function ($e) { return ['id' => (int)$e['id'], 'name' => $e['name'], 'code' => $e['code'], 'active' => (int)$e['active']]; }, $emps),
        'departments' => $depts];
}

// أعداد الطلبات اللي مستنية إجراء من المستخدم في كل صفحة (على القائمة الجانبية)
function req_counts()
{
    need_any(FIN_PAGES);
    $me = (int)current_user()['id'];
    $out = ['team' => 0, 'committee' => 0, 'exec' => 0];
    if (can('pg_req_team')) {
        $out['team'] = count(array_filter(pr_rows("r.status = 'manager'"), function ($r) { return $r['can_approve']; }))
            + count(array_filter(maint_rows("m.status = 'manager'", []), function ($r) { return $r['can_approve']; }));
    }
    if (can('pg_req_committee')) {
        $out['committee'] = count(array_filter(pr_rows("r.status = 'committee'"), function ($r) { return $r['can_decide']; }))
            + count(array_filter(maint_rows("m.status = 'committee'", []), function ($r) { return $r['can_decide']; }));
    }
    if (can('pg_req_exec')) {
        $out['exec'] = count(array_filter(pr_rows("r.status = 'exec'"), function ($r) use ($me) { return $r['can_execute'] && ((int)$r['assigned_to'] === $me || !$r['assigned_to'] || can('req_admin')); }));
        if (can('exec_maint')) {
            // الصيانة: الطلبات الجديدة اللي مستنية رد (فريق الـ IT: كلها، والمنفّذ: المسندة إليه)
            $out['exec'] += count(array_filter(maint_rows("m.status = 'new'", []), function ($r) use ($me) { return $r['can_execute'] && (can('maint_all') || (int)$r['assigned_to'] === $me); }));
        }
    }
    return $out;
}

// قوائم الطلبات حسب الصفحة (view):
// mine = طلباتي، team = طلبات الفريق (نطاق المدير، من غير طلباته)، committee = اللي وصل للجنة، exec = بانتظار التنفيذ وتم التنفيذ (المسند إليه)
function pr_list()
{
    $view = req_view();
    $where = ['1=1'];
    $params = [];
    $me = (int)current_user()['id'];
    $k = in_str('kind', 16);
    if (isset(PR_KINDS[$k])) {
        $where[] = 'r.kind = ?';
        $params[] = $k;
    }
    if ($view === 'mine') {
        $where[] = 'r.user_id = ?';
        $params[] = $me;
    } elseif ($view === 'team') {
        $ids = pr_scope_ids();
        if ($ids !== null) {
            $where[] = $ids ? 'r.employee_id IN (' . implode(',', $ids) . ')' : '0';
        }
        // طلبات غيري (طلباتي في «طلباتي»)، ومدير النظام بيشوف طلباته كمان علشان يمشّيها في الدورة
        if (!can('req_admin')) {
            $where[] = 'r.user_id <> ?';
            $params[] = $me;
        }
    } elseif ($view === 'committee') {
        $where[] = "(r.status = 'committee' OR r.committee_at IS NOT NULL OR r.rejected_stage = 'committee')";
    } else {
        if (!isset(PR_KINDS[$k])) {
            fail('اختر نوع الطلبات');
        }
        need('exec_' . $k);
        $where[] = "r.status IN ('exec', 'done')";
        if (!can('fin_all') && !can('req_admin')) {
            $where[] = 'r.assigned_to = ?';
            $params[] = $me;
        }
    }
    $st = in_str('status', 16);
    if ($st === 'open') {
        $where[] = "r.status IN ('manager', 'committee', 'exec')";
    } elseif (isset(PR_STATUSES[$st])) {
        $where[] = 'r.status = ?';
        $params[] = $st;
    }
    $mine = in_str('mine', 4);
    if ($mine === 'appr') {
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
    req_emp_filters($where, $params, 'r.employee_id');
    if ($a = in_int('assigned_to')) {
        $where[] = 'r.assigned_to = ?';
        $params[] = $a;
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
        $rows = array_values(array_filter($rows, function ($r) { return $r['can_approve'] || $r['can_decide'] || $r['can_execute']; }));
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

// المرحلة اللي بعد موافقة المدير: دايمًا اللجنة (لو مفيش أعضاء متحددين مدير النظام بيقرر ويسند)
function pr_after_manager()
{
    return 'committee';
}

// المنفّذ اللي اختاره عضو اللجنة: لازم يكون من «منفذو الطلبات»
function fin_read_assignee()
{
    $a = in_int('assigned_to');
    if (!$a || !in_array($a, fin_executors(), true)) {
        fail(fin_executors() ? 'اختر منفّذ الطلب' : 'لم يُحدَّد منفذو الطلبات بعد. أضفهم من «إعدادات الطلبات»');
    }
    return $a;
}

function pr_save()
{
    $u = current_user();
    $kind = in_str('kind', 16) === 'expense' ? 'expense' : 'purchase';
    need($kind === 'expense' ? 'ec_add' : 'pr_add');
    $empId = $u['employee_id'] ? (int)$u['employee_id'] : null;
    // الحساب لازم يكون مربوط بموظف نشط (علشان يتعرف مديره من الهيكل)، وإلا الطلب مابيتقدمش
    if (!$empId || !q_val('SELECT active FROM employees WHERE id = ?', [$empId])) {
        fail(REQ_NO_EMP_MSG);
    }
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
    // لو مالوش مدير مباشر (أعلى الهيكل) الطلب بيروح للجنة على طول
    $status = req_first_status($empId);
    tx_begin();
    $id = insert('purchase_requests', ['req_no' => '', 'kind' => $kind, 'category' => in_str('category', 100) ?: null, 'employee_id' => $empId, 'user_id' => $u['id'], 'maint_id' => $maintId, 'purpose' => $purpose,
        'needed_by' => $kind === 'purchase' ? in_date('needed_by') : null, 'status' => $status, 'created_at' => now(), 'updated_at' => now()]);
    $no = pr_no($kind, $id, today());
    update('purchase_requests', $id, ['req_no' => $no]);
    $itemIds = [];
    foreach ($items as $it) {
        $itemIds[] = insert('purchase_request_items', $it + ['request_id' => $id]);
    }
    log_activity(PR_KINDS[$kind], 'purchase', $id, $no . ' — ' . count($items) . ' سطر' . ($maintId ? ' (صيانة #' . $maintId . ')' : '') . ($status !== 'manager' ? ' — أُحيل مباشرة: ' . pr_status_label($kind, $status) : ''));
    tx_commit();
    return ['id' => $id, 'req_no' => $no, 'status' => $status, 'item_ids' => $itemIds];
}

// ---------- مرفقات الطلب (فواتير، إيصالات، عروض أسعار): PDF أو صور
const PR_FILE_OPEN = ['manager', 'committee', 'exec'];
const PR_FILES_MAX = 20;

function pr_attach()
{
    need_any(['pr_attach', 'fin_execute', 'req_admin']);
    lock_row('purchase_requests', in_int('id'));
    $r = pr_get_row(in_int('id'));
    if (!$r['can_attach']) {
        fail(in_array($r['status'], PR_FILE_OPEN, true) ? 'إرفاق الفواتير للمنفّذ المسند إليه الطلب أثناء التنفيذ، أو لصاحب الطلب' : 'لا يمكن إرفاق ملفات بطلب مغلق');
    }
    if (count($r['files']) >= PR_FILES_MAX) {
        fail('الحد الأقصى ' . PR_FILES_MAX . ' ملفًا في الطلب الواحد');
    }
    // فاتورة سطر معيّن (بيان) أو مرفق عام للطلب
    $itemId = in_int('item_id') ?: null;
    $line = null;
    if ($itemId) {
        foreach ($r['items'] as $n => $it) {
            if ($it['id'] === $itemId) {
                $line = $n + 1;
            }
        }
        if (!$line) {
            fail('السطر غير موجود في هذا الطلب');
        }
    }
    $f = store_upload('requests/' . (int)$r['id']);
    $id = insert('purchase_request_files', $f + ['request_id' => $r['id'], 'item_id' => $itemId, 'uploaded_by' => current_user()['id'], 'uploaded_at' => now()]);
    log_activity('إرفاق ملف بطلب', 'purchase', $r['id'], $r['req_no'] . ($line ? ' — سطر ' . $line : '') . ' — ' . $f['file_name']);
    return ['id' => $id];
}

function pr_file_row($id)
{
    $f = q_one('SELECT * FROM purchase_request_files WHERE id = ?', [(int)$id]);
    if (!$f) {
        fail('الملف غير موجود', 404);
    }
    return [$f, pr_get_row($f['request_id'])];
}

function pr_file_delete()
{
    need_any(['pr_attach', 'fin_execute', 'req_admin']);
    [$f, $r] = pr_file_row(in_int('id'));
    if (!$r['can_unattach'] || (int)$f['uploaded_by'] !== (int)current_user()['id']) {
        fail('يحذف المرفق من رفعه فقط: المنفّذ قبل «تم التنفيذ»، وصاحب الطلب قبل أي موافقة');
    }
    q('DELETE FROM purchase_request_files WHERE id = ?', [$f['id']]);
    @unlink(attachments_dir() . '/' . $f['file']);
    log_activity('حذف مرفق من طلب', 'purchase', $r['id'], $r['req_no'] . ' — ' . $f['file_name']);
    return ['ok' => true];
}

// عرض أو تنزيل مرفق: لكل من يرى الطلب نفسه
function pr_send_file()
{
    need_any(FIN_PAGES);
    [$f] = pr_file_row(in_int('id'));
    $path = attachments_dir() . '/' . $f['file'];
    if (!preg_match('~^requests/\d+/[a-f0-9]+\.(pdf|jpg|png)$~', $f['file']) || !is_file($path)) {
        fail('الملف غير موجود على الخادم', 404);
    }
    session_write_close();
    $name = $f['file_name'] ?: basename($path);
    header('Content-Type: ' . $f['mime']);
    header('Content-Length: ' . filesize($path));
    header('Content-Disposition: ' . (in('download') ? 'attachment' : 'inline') . '; filename="' . preg_replace('/[^A-Za-z0-9._-]+/', '-', $name) . '"; filename*=UTF-8\'\'' . rawurlencode($name));
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    readfile($path);
    exit;
}

// approve: موافقة المدير. decide: قرار عضو اللجنة (decision = approve مع المنفّذ assigned_to، أو reject).
// reject: المدير أو المنفّذ. done: المنفّذ (تم التنفيذ). cancel: صاحب الطلب قبل موافقة المدير
function pr_action()
{
    need_any(FIN_PAGES);
    // قفل الطلب: موافقتين أو قرارين في نفس اللحظة مايتنفذوش على نفس المرحلة
    lock_row('purchase_requests', in_int('id'));
    $r = pr_get_row(in_int('id'));
    $op = in_str('op', 16);
    $note = in_str('note', 1000);
    $u = current_user();
    $row = ['updated_at' => now()];
    if ($op === 'approve' && $r['can_approve']) {
        $row += ['status' => pr_after_manager(), 'manager_user_id' => $u['id'], 'manager_at' => now(), 'manager_note' => $note];
        $msg = 'موافقة المدير على ' . $r['kind_label'];
    } elseif ($op === 'approve') {
        fail('لا يمكنك الموافقة على هذا الطلب');
    } elseif ($op === 'decide' && in_str('decision', 16) === 'approve') {
        if (!$r['can_decide']) {
            fail('لا يمكنك اتخاذ قرار اللجنة في هذا الطلب');
        }
        $a = fin_read_assignee();
        $row += ['status' => 'exec', 'committee_user_id' => $u['id'], 'committee_at' => now(), 'committee_note' => $note, 'assigned_to' => $a];
        $msg = 'موافقة اللجنة على ' . $r['kind_label'] . ' وإسناده إلى ' . q_val('SELECT name FROM users WHERE id = ?', [$a]);
    } elseif ($op === 'reject' || $op === 'decide') {
        if (!$r['can_approve'] && !$r['can_decide']) {
            fail('لا يمكنك رفض هذا الطلب');
        }
        if (mb_strlen($note) < 3) {
            fail('اكتب سبب الرفض');
        }
        if ($r['can_decide']) {
            $row += ['committee_user_id' => $u['id'], 'committee_at' => now(), 'committee_note' => $note];
        }
        $row += ['status' => 'rejected', 'rejected_by' => $u['id'], 'rejected_at' => now(), 'reject_reason' => $note, 'rejected_stage' => $r['status']];
        $msg = 'رفض ' . $r['kind_label'];
    } elseif ($op === 'done') {
        if (!$r['can_execute']) {
            fail('لا يمكنك تنفيذ هذا الطلب');
        }
        $row += ['status' => 'done', 'done_by' => $u['id'], 'done_at' => now(), 'done_note' => $note];
        $msg = 'تنفيذ ' . $r['kind_label'];
    } elseif ($op === 'cancel') {
        if (!$r['can_cancel']) {
            fail(req_can_cancel($r) ? 'لا يمكنك إلغاء هذا الطلب: الإلغاء لصاحب الطلب ممن لديه صلاحية «إلغاء طلبه قبل موافقة المدير»' : 'لا يمكن إلغاء الطلب بعد موافقة المدير أو قرار اللجنة');
        }
        $row += ['status' => 'cancelled'];
        $msg = 'إلغاء ' . $r['kind_label'];
    } else {
        fail('إجراء غير معروف');
    }
    update('purchase_requests', $r['id'], $row);
    log_activity($msg, 'purchase', $r['id'], $r['req_no'] . ($note !== '' ? ' — ' . $note : ''));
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

// تنبيه الـ HR («الهيكل التنظيمي»): كل اللي بيوقّف الطلبات
//   managers: مدير في الشجرة مالوش حساب مستخدم مربوط ومفعّل (no_account)، أو حسابه من غير صلاحية الموافقة وصفحة «طلبات الفريق» (no_perm)
//   accounts: حسابات مفعّلة بصلاحية تقديم طلبات ومش مربوطة بموظف (مايقدروش يقدّموا طلبات)
//   stuck: عدد الطلبات المفتوحة المتوقفة عند مدير من دول
function hr_link_alerts()
{
    need('pg_hrorg');
    need('hr_link_alerts');
    $users = q_all('SELECT id, name, username, employee_id, perms FROM users WHERE active = 1');
    $byEmp = [];
    foreach ($users as $u) {
        if ($u['employee_id']) {
            $byEmp[(int)$u['employee_id']] = $u;
        }
    }
    $managers = [];
    foreach (q_all('SELECT e.id, e.name, e.code, d.name AS dept FROM employees e LEFT JOIN departments d ON d.id = e.dept_id WHERE e.active = 1 AND e.is_manager = 1 AND e.dept_id IS NOT NULL ORDER BY e.name') as $e) {
        $u = $byEmp[(int)$e['id']] ?? null;
        $p = $u ? user_perms($u) : [];
        $issue = !$u ? 'no_account' : (!in_array('fin_approve', $p, true) || !in_array('pg_req_team', $p, true) ? 'no_perm' : null);
        if ($issue) {
            $managers[] = ['id' => (int)$e['id'], 'name' => $e['name'], 'code' => $e['code'], 'dept' => $e['dept'], 'issue' => $issue, 'username' => $u['username'] ?? null];
        }
    }
    $accounts = [];
    foreach ($users as $u) {
        if (!$u['employee_id'] && array_intersect(['pr_add', 'ec_add', 'maint_request', 'pg_req_mine'], user_perms($u))) {
            $accounts[] = ['id' => (int)$u['id'], 'name' => $u['name'], 'username' => $u['username']];
        }
    }
    // إدارات فيها موظفين ومالهاش مدير: طلباتهم بتقف
    $depts = [];
    $names = array_column(q_all('SELECT id, name FROM departments'), 'name', 'id');
    foreach (hr_request_manager_sets() as $s) {
        if (!$s['ids'] && $s['dept']) {
            $depts[$s['dept']] = ($depts[$s['dept']] ?? 0) + 1;
        }
    }
    $depts = array_map(function ($id, $n) use ($names) { return ['id' => (int)$id, 'name' => $names[$id] ?? '', 'count' => $n]; }, array_keys($depts), $depts);
    $stuck = 0;
    foreach (q_all("SELECT employee_id FROM purchase_requests WHERE status = 'manager' UNION ALL SELECT employee_id FROM maintenance_requests WHERE status = 'manager'") as $r) {
        if (req_manager_blocked($r['employee_id'])) {
            $stuck++;
        }
    }
    return ['managers' => $managers, 'accounts' => $accounts, 'depts' => $depts, 'stuck' => $stuck];
}

