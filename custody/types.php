<?php
// إعدادات الأصناف: إضافة وتعديل أنواع الأصناف (أجهزة وغيرها) وحقول كل نوع، لمدير النظام.
// التعريفات بتتحفظ في جدول item_types بنفس شكل types.json، فباقي النظام (النماذج، الجداول، Excel، الطباعة) بيقرأها زي ما هي.

const TYPE_ICONS = ['fa-laptop', 'fa-desktop', 'fa-tablet', 'fa-mobile', 'fa-print', 'fa-television', 'fa-hdd-o', 'fa-keyboard-o', 'fa-headphones',
    'fa-camera', 'fa-video-camera', 'fa-microphone', 'fa-plug', 'fa-signal', 'fa-wifi', 'fa-credit-card', 'fa-car', 'fa-wrench', 'fa-key',
    'fa-briefcase', 'fa-archive', 'fa-cube', 'fa-cubes', 'fa-book', 'fa-medkit', 'fa-tags'];
const TYPE_COLORS = ['#0093e9', '#31c860', '#ff6a00', '#7b5ea7', '#f96a74', '#13a8a8', '#c99a06', '#5a6b7b'];
const TYPE_GROUPS = ['أجهزة', 'أثاث', 'أدوات ومعدات', 'اتصالات', 'أخرى'];
// أنواع الحقول اللي تتعمل من الإعدادات. "ref" (ربط بصنف آخر) موجود في التعريفات القديمة بس ومايتعملش جديد
const FIELD_KINDS = ['text' => 'نص', 'suggest' => 'نص مع اقتراحات', 'list' => 'اختيار من قائمة', 'checks' => 'اختيار متعدد', 'number' => 'رقم', 'date' => 'تاريخ'];

function field_kind(array $f)
{
    $in = $f['input'] ?? '';
    if ($in === 'item_ref') {
        return 'ref';
    }
    if (in_array($in, ['checks', 'number', 'date'], true)) {
        return $in;
    }
    if (!empty($f['options'])) {
        return 'list';
    }
    return !empty($f['suggest']) ? 'suggest' : 'text';
}

// شكل التعريفات لصفحة الإعدادات: كل حقل معاه نوعه وأماكن ظهوره
function types_settings_view()
{
    $counts = [];
    foreach (q_all('SELECT type, COUNT(*) AS n FROM items GROUP BY type') as $r) {
        $counts[$r['type']] = (int)$r['n'];
    }
    $out = [];
    foreach (asset_types() as $key => $def) {
        $fields = array_map(function ($f) use ($def) {
            return [
                'key' => $f['key'],
                'label' => $f['label'],
                'kind' => field_kind($f),
                'options' => array_values($f['options'] ?? $f['suggest'] ?? []),
                'required' => !empty($f['required']),
                'ltr' => !empty($f['ltr']),
                'in_name' => in_array($f['key'], $def['name'] ?? [], true),
                'in_summary' => in_array($f['key'], $def['summary'] ?? [], true),
                'in_columns' => in_array($f['key'], $def['columns'] ?? [], true),
                'in_filters' => in_array($f['key'], $def['filters'] ?? [], true),
                'has_rule' => !empty($f['pattern']),
                'system' => $f['key'] === 'serial_no',
            ];
        }, $def['fields']);
        $out[] = [
            'key' => $key, 'label' => $def['label'], 'plural' => $def['plural'] ?? $def['label'], 'group' => $def['group'] ?? 'أخرى',
            'icon' => $def['icon'] ?? 'fa-cube', 'color' => $def['color'] ?? '#5a6b7b', 'prefix' => $def['prefix'],
            'active' => $def['active'] ?? true, 'org' => !empty($def['org']), 'items_count' => $counts[$key] ?? 0, 'fields' => $fields, 'life_months' => (int)($def['life_months'] ?? 0) ?: null,
        ];
    }
    return ['types' => $out, 'icons' => TYPE_ICONS, 'colors' => TYPE_COLORS, 'groups' => TYPE_GROUPS, 'kinds' => FIELD_KINDS];
}

function type_text($v, $max = 60)
{
    return trim(mb_substr(preg_replace('/\s+/u', ' ', (string)$v), 0, $max));
}

// يتحقق من التعريف اللي جاي من صفحة الإعدادات ويبنيه بشكل types.json، مع الحفاظ على خصائص الحقول القديمة (شروط التحقق، الربط...)
function build_type_def(array $in, $old, $key)
{
    $types = asset_types();
    $label = type_text($in['label'] ?? '');
    if ($label === '') {
        fail('اكتب اسم الصنف');
    }
    $plural = type_text($in['plural'] ?? '') ?: $label;
    $group = type_text($in['group'] ?? '') ?: 'أخرى';
    $prefix = strtoupper(trim((string)($in['prefix'] ?? '')));
    if (!preg_match('/^[A-Z]{2,5}$/', $prefix)) {
        fail('بادئة الكود من 2 لـ 5 حروف إنجليزي، مثل LT أو PRN');
    }
    foreach ($types as $k => $t) {
        if ($k === $key) {
            continue;
        }
        if (mb_strtolower($t['label']) === mb_strtolower($label)) {
            fail('فيه صنف تاني اسمه «' . $label . '»');
        }
        if ($t['prefix'] === $prefix) {
            fail('بادئة الكود ' . $prefix . ' مستخدمة للصنف «' . $t['label'] . '»');
        }
    }
    $icon = in_array($in['icon'] ?? '', TYPE_ICONS, true) ? $in['icon'] : 'fa-cube';
    $color = in_array($in['color'] ?? '', TYPE_COLORS, true) ? $in['color'] : TYPE_COLORS[0];

    $oldFields = [];
    foreach ($old['fields'] ?? [] as $f) {
        $oldFields[$f['key']] = $f;
    }
    $rows = array_values(array_filter((array)($in['fields'] ?? []), 'is_array'));
    if (!$rows) {
        fail('الصنف لازم يكون فيه حقل واحد على الأقل');
    }
    if (count($rows) > 40) {
        fail('أقصى عدد للحقول 40 حقل');
    }
    $fields = [];
    $name = $summary = $columns = $filters = [];
    $labels = [];
    $hasSerial = false;
    foreach ($rows as $i => $r) {
        $fk = (string)($r['key'] ?? '');
        $prev = $oldFields[$fk] ?? null;
        if ($fk !== '' && !$prev && $fk !== 'serial_no') {
            fail('حقل غير معروف، افتح الإعدادات من جديد');
        }
        if ($fk === '') {
            do {
                $fk = 'f_' . bin2hex(random_bytes(3));
            } while (isset($oldFields[$fk]));
        }
        $flabel = type_text($r['label'] ?? '', 80);
        if ($flabel === '') {
            fail('اكتب اسم الحقل رقم ' . ($i + 1));
        }
        if (isset($labels[$flabel])) {
            fail('اسم الحقل «' . $flabel . '» متكرر');
        }
        $labels[$flabel] = true;
        $kind = (string)($r['kind'] ?? 'text');
        if ($prev && field_kind($prev) === 'ref') {
            $kind = 'ref';
        } elseif ($fk === 'serial_no') {
            $kind = 'text';
            $hasSerial = true;
        } elseif (!isset(FIELD_KINDS[$kind])) {
            fail('نوع الحقل «' . $flabel . '» غير صحيح');
        }
        $f = $prev ?: [];
        $f['key'] = $fk;
        $f['label'] = $flabel;
        unset($f['input'], $f['options'], $f['suggest']);
        $opts = array_values(array_unique(array_filter(array_map(function ($o) {
            return type_text($o, 100);
        }, (array)($r['options'] ?? [])), 'strlen')));
        if (count($opts) > 200) {
            fail('أقصى عدد للاختيارات في الحقل «' . $flabel . '» 200 اختيار');
        }
        switch ($kind) {
            case 'ref':
                $f['input'] = 'item_ref';
                foreach (['ref_type', 'column'] as $k) {
                    $f[$k] = $prev[$k];
                }
                break;
            case 'list':
            case 'checks':
                if (!$opts) {
                    fail('اكتب الاختيارات للحقل «' . $flabel . '» (كل اختيار في سطر)');
                }
                $f['options'] = $opts;
                if ($kind === 'checks') {
                    $f['input'] = 'checks';
                }
                break;
            case 'suggest':
                if ($opts) {
                    $f['suggest'] = $opts;
                }
                break;
            case 'number':
            case 'date':
                $f['input'] = $kind;
                break;
        }
        // شرط التحقق (زي IMEI أو رقم الخط) بيفضل بس لو الحقل لسه نص
        if (!in_array($kind, ['text', 'suggest'], true)) {
            unset($f['pattern'], $f['pattern_msg'], $f['placeholder']);
        }
        if (!empty($r['required'])) {
            $f['required'] = true;
        } else {
            unset($f['required']);
        }
        if (!empty($r['ltr'])) {
            $f['ltr'] = true;
        } else {
            unset($f['ltr']);
        }
        $fields[] = $f;
        foreach (['in_name' => 'name', 'in_summary' => 'summary', 'in_columns' => 'columns', 'in_filters' => 'filters'] as $flag => $list) {
            // الاختيار المتعدد مايدخلش في اسم الصنف
            if (!empty($r[$flag]) && !($flag === 'in_name' && $kind === 'checks')) {
                ${$list}[] = $fk;
            }
        }
    }
    if (!$hasSerial) {
        fail('حقل الرقم التسلسلي أساسي ومينفعش يتشال (تقدر تغيّر اسمه أو تخليه مش مطلوب)');
    }
    if (!$columns) {
        $columns = ['serial_no'];
    }
    $def = $old ?: [];
    $def = array_merge($def, [
        'label' => $label, 'plural' => $plural, 'group' => $group, 'color' => $color, 'icon' => $icon, 'prefix' => $prefix,
        'name' => $name, 'fields' => $fields, 'summary' => $summary, 'columns' => $columns, 'filters' => $filters,
    ]);
    // العمر الافتراضي المعتاد للنوع (بالشهور)، وأي صنف يقدر يغيّره لنفسه
    $life = (int)($in['life_months'] ?? 0);
    if ($life < 0 || $life > 600) {
        fail('العمر الافتراضي من شهر لـ 50 سنة');
    }
    if ($life) {
        $def['life_months'] = $life;
    } else {
        unset($def['life_months']);
    }
    // عهدة (بتتسلم لموظف) ولا أصل مؤسسة (سجل بس). التحويل مايتعملش والأصناف في وضع مايناسبش النوع الجديد
    $org = !empty($in['org']);
    if ($key && $org !== !empty($old['org'])) {
        if ($org && q_val('SELECT COUNT(*) FROM custody c JOIN items i ON i.id = c.item_id WHERE i.type = ? AND (c.in_handover_id IS NULL OR ' . pending_return_sql() . ')', [$key])) {
            fail('فيه أصناف من النوع ده مع موظفين (أو مرتجع مستني التوقيع). رجّعها المخزن الأول، وبعدين حوّل النوع لأصل مؤسسة');
        }
        if (!$org && q_val('SELECT COUNT(*) FROM items WHERE type = ? AND status IN (?, ?)', [$key, ST_SERVICE, ST_MAINT])) {
            fail('فيه أصناف من النوع ده حالتها «في الخدمة» أو «جاري الصيانة». غيّرها لـ «المخزن» الأول، علشان العهدة بتتسلم من المخزن بسند');
        }
    }
    if ($org) {
        $def['org'] = true;
    } else {
        unset($def['org']);
    }
    if (empty($in['active'])) {
        $def['active'] = false;
    } else {
        unset($def['active']);
    }
    return $def;
}

function save_type()
{
    need('settings');
    $key = (string)in('key', '');
    $old = $key !== '' ? (asset_types()[$key] ?? null) : null;
    if ($key !== '' && !$old) {
        fail('الصنف غير موجود، افتح الإعدادات من جديد', 404);
    }
    $def = build_type_def((array)in('def', []), $old, $key);
    $json = json_encode($def, JSON_UNESCAPED_UNICODE);
    if ($old) {
        q('UPDATE item_types SET def = ?, updated_at = ? WHERE type_key = ?', [$json, now(), $key]);
        log_activity('تعديل إعدادات صنف', 'type', null, $def['label'] . ' (' . count($def['fields']) . ' حقل)' . (($def['active'] ?? true) ? '' : ' — متوقف'));
    } else {
        do {
            $key = 't_' . bin2hex(random_bytes(4));
        } while (isset(asset_types()[$key]));
        q('INSERT INTO item_types (type_key, def, sort, created_at) VALUES (?, ?, ?, ?)',
            [$key, $json, (int)q_val('SELECT COALESCE(MAX(sort), 0) FROM item_types') + 10, now()]);
        log_activity('إضافة صنف جديد', 'type', null, $def['label'] . ' — ' . $def['group'] . ' (' . count($def['fields']) . ' حقل)');
    }
    asset_types(true);
    used_types(true);
    return ['key' => $key];
}

function delete_type()
{
    need('settings');
    $key = (string)in('key', '');
    $def = asset_types()[$key] ?? null;
    if (!$def) {
        fail('الصنف غير موجود', 404);
    }
    if ($n = (int)q_val('SELECT COUNT(*) FROM items WHERE type = ?', [$key])) {
        fail('مينفعش تمسح «' . $def['label'] . '» لأن عليه ' . $n . ' صنف متسجل. تقدر توقفه بدل المسح');
    }
    foreach (asset_types() as $k => $t) {
        foreach ($t['fields'] as $f) {
            if (($f['ref_type'] ?? '') === $key && $k !== $key) {
                fail('«' . $t['label'] . '» فيه حقل مربوط بالصنف ده، ومينفعش يتمسح');
            }
        }
    }
    if (count(asset_types()) <= 1) {
        fail('لازم يفضل صنف واحد على الأقل');
    }
    q('DELETE FROM item_types WHERE type_key = ?', [$key]);
    log_activity('حذف صنف', 'type', null, $def['label']);
    return ['ok' => true];
}

function reorder_types()
{
    need('settings');
    $keys = array_values(array_filter((array)in('keys', []), 'is_string'));
    $all = array_keys(asset_types());
    if (count($keys) !== count($all) || array_diff($all, $keys)) {
        fail('ترتيب غير صحيح، افتح الإعدادات من جديد');
    }
    foreach ($keys as $i => $k) {
        q('UPDATE item_types SET sort = ? WHERE type_key = ?', [($i + 1) * 10, $k]);
    }
    return ['ok' => true];
}
