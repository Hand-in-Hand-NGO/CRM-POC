<?php
// إطار اختبارات بسيط بدون مكتبات خارجية: عميل HTTP بكوكيز وCSRF + تأكيدات + تقرير
// بيتشغّل من سطر الأوامر بس (run.php)، والـ Nginx بيمنع الوصول لفولدر tests

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

final class T
{
    public static $base = '';
    public static $appDir = '';
    public static $cainfo = '';    // --cacert: شهادة سيرفر اختبار موقّعة ذاتيًا (HTTPS)
    public static $exec = [];      // --exec: تشغيل أدوات tools/ جوه حاوية (مثلا docker compose exec -T app)
    public static $results = [];   // [case, name, ok, detail, ms]
    public static $case = '';
    public static $ctx = [];       // بيانات مشتركة بين ملفات الاختبار (ids ...)

    public static function ok($cond, $name, $detail = '')
    {
        self::$results[] = [self::$case, $name, (bool)$cond, $cond ? '' : (string)$detail];
        echo ($cond ? "  \033[32m✓\033[0m " : "  \033[31m✗\033[0m ") . $name . ($cond || $detail === '' ? '' : "\n      → " . $detail) . "\n";
        return (bool)$cond;
    }

    public static function eq($actual, $expected, $name)
    {
        return self::ok($actual === $expected, $name, 'المتوقع ' . json_encode($expected, JSON_UNESCAPED_UNICODE) . ' والفعلي ' . json_encode($actual, JSON_UNESCAPED_UNICODE));
    }

    // الرد لازم يكون فشل بكود معيّن
    public static function denied($r, $code, $name)
    {
        return self::ok(!$r['ok'] && $r['code'] === $code, $name, 'الكود ' . $r['code'] . ' — ' . ($r['error'] ?? json_encode($r['data'], JSON_UNESCAPED_UNICODE)));
    }

    public static function success($r, $name)
    {
        return self::ok($r['ok'], $name, 'الكود ' . $r['code'] . ' — ' . ($r['error'] ?? ''));
    }
}

final class Client
{
    private $ch;
    public $csrf = '';
    public $last = null;

    public function __construct()
    {
        $this->ch = curl_init();
        curl_setopt_array($this->ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_COOKIEFILE => '',      // كوكيز في الذاكرة لكل عميل = جلسة مستقلة
            CURLOPT_HEADER => true,
            CURLOPT_TIMEOUT => 60,
        ]);
        if (T::$cainfo !== '') {
            curl_setopt($this->ch, CURLOPT_CAINFO, T::$cainfo);
        }
        $this->refresh();
    }

    public function refresh()
    {
        $r = $this->get('auth.me');
        $this->csrf = $r['data']['csrf'] ?? $this->csrf;
        return $r;
    }

    public function get($action, array $params = [])
    {
        return $this->request('GET', $action, $params);
    }

    public function post($action, array $data = [], $csrf = null)
    {
        return $this->request('POST', $action, $data, $csrf);
    }

    // رفع ملفات: $files = ['field' => ['/path', 'mime', 'name']]
    public function upload($action, array $fields, array $files)
    {
        foreach ($files as $k => $f) {
            $fields[$k] = new CURLFile($f[0], $f[1], $f[2]);
        }
        return $this->request('POST', $action, $fields, null, true);
    }

    public function raw($path, $method = 'GET')
    {
        curl_setopt_array($this->ch, [CURLOPT_URL => T::$base . '/' . ltrim($path, '/'), CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPGET => $method === 'GET', CURLOPT_HTTPHEADER => []]);
        $resp = curl_exec($this->ch);
        $hs = curl_getinfo($this->ch, CURLINFO_HEADER_SIZE);
        return ['code' => curl_getinfo($this->ch, CURLINFO_RESPONSE_CODE), 'headers' => substr($resp, 0, $hs), 'body' => substr($resp, $hs)];
    }

    // تجهيز الطلب من غير تنفيذ (للتشغيل المتوازي في t_parallel)
    public function prepare($method, $action, array $data = [], $multipart = false)
    {
        $url = T::$base . '/api.php?action=' . rawurlencode($action);
        $headers = ['X-CSRF-Token: ' . $this->csrf];
        $ch = curl_copy_handle($this->ch);
        if ($method === 'GET') {
            curl_setopt_array($ch, [CURLOPT_HTTPGET => true, CURLOPT_URL => $url . ($data ? '&' . http_build_query($data) : ''), CURLOPT_HTTPHEADER => $headers]);
        } else {
            if (!$multipart) {
                $headers[] = 'Content-Type: application/json';
            }
            curl_setopt_array($ch, [CURLOPT_CUSTOMREQUEST => 'POST', CURLOPT_URL => $url, CURLOPT_HTTPHEADER => $headers,
                CURLOPT_POSTFIELDS => $multipart ? $data : json_encode($data, JSON_UNESCAPED_UNICODE)]);
        }
        return $ch;
    }

    public function cookies()
    {
        return curl_getinfo($this->ch, CURLINFO_COOKIELIST);
    }

    private function request($method, $action, array $data, $csrf = null, $multipart = false)
    {
        $url = T::$base . '/api.php?action=' . rawurlencode($action);
        $headers = ['X-CSRF-Token: ' . ($csrf ?? $this->csrf)];
        $opts = [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_POSTFIELDS => null, CURLOPT_HTTPGET => false];
        if ($method === 'GET') {
            if ($data) {
                $url .= '&' . http_build_query($data);
            }
            $opts[CURLOPT_HTTPGET] = true;
            $opts[CURLOPT_CUSTOMREQUEST] = null;
        } elseif ($multipart) {
            $opts[CURLOPT_POSTFIELDS] = $data;
        } else {
            $headers[] = 'Content-Type: application/json';
            $opts[CURLOPT_POSTFIELDS] = json_encode($data, JSON_UNESCAPED_UNICODE);
        }
        $opts[CURLOPT_URL] = $url;
        $opts[CURLOPT_HTTPHEADER] = $headers;
        curl_setopt_array($this->ch, $opts);
        $t = microtime(true);
        $resp = curl_exec($this->ch);
        $ms = (microtime(true) - $t) * 1000;
        $hs = curl_getinfo($this->ch, CURLINFO_HEADER_SIZE);
        $code = curl_getinfo($this->ch, CURLINFO_RESPONSE_CODE);
        $body = substr((string)$resp, $hs);
        $j = json_decode($body, true);
        $this->last = ['ok' => is_array($j) && !empty($j['ok']), 'code' => $code, 'data' => $j['data'] ?? null, 'error' => $j['error'] ?? (is_array($j) ? null : substr($body, 0, 300)), 'ms' => $ms, 'headers' => substr((string)$resp, 0, $hs), 'body' => $body];
        if ($code >= 500) {
            T::$ctx['server_errors'][] = $action . ' → ' . $code . ' ' . ($this->last['error'] ?? '');
        }
        return $this->last;
    }

    public function login($username, $password)
    {
        $r = $this->post('auth.login', ['username' => $username, 'password' => $password]);
        $this->refresh();
        return $r;
    }
}

// TOTP مستقل عن كود السيستم (علشان الاختبار يتحقق من التنفيذ مش يعيد استخدامه)
function t_totp($b32, $offsetSteps = 0)
{
    $alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $bits = '';
    foreach (str_split(strtoupper(rtrim($b32, '='))) as $c) {
        $bits .= str_pad(decbin(strpos($alpha, $c)), 5, '0', STR_PAD_LEFT);
    }
    $key = '';
    foreach (str_split($bits, 8) as $b) {
        if (strlen($b) === 8) {
            $key .= chr(bindec($b));
        }
    }
    $step = intdiv(time(), 30) + $offsetSteps;
    $h = hash_hmac('sha1', pack('J', $step), $key, true);
    $o = ord($h[19]) & 0xf;
    $n = ((ord($h[$o]) & 0x7f) << 24) | (ord($h[$o + 1]) << 16) | (ord($h[$o + 2]) << 8) | ord($h[$o + 3]);
    return str_pad((string)($n % 1000000), 6, '0', STR_PAD_LEFT);
}

// اسم عشوائي قصير للبيانات اللي بتتعمل أثناء الاختبار
function t_uid($prefix)
{
    return $prefix . substr(bin2hex(random_bytes(4)), 0, 6);
}

function t_admin()
{
    static $c = null;
    if (!$c) {
        $c = new Client();
        $r = $c->login(T::$ctx['admin_user'], T::$ctx['admin_pass']);
        if (!$r['ok']) {
            throw new RuntimeException('دخول مدير الاختبار فشل: ' . ($r['error'] ?? ''));
        }
    }
    return $c;
}

// مستخدم اختبار بصلاحيات محددة. بيرجع [Client, id, username, password]
function t_user(array $perms, array $extra = [])
{
    $u = t_uid('u');
    $pw = 'Tst-' . bin2hex(random_bytes(6)) . '9a';
    $r = t_admin()->post('users.save', array_merge(['username' => $u, 'password' => $pw, 'name' => 'مستخدم اختبار ' . $u, 'role' => 'user', 'perms' => $perms, 'active' => 1], $extra));
    if (!$r['ok']) {
        throw new RuntimeException('إنشاء مستخدم اختبار فشل: ' . ($r['error'] ?? ''));
    }
    $id = (int)($r['data']['id'] ?? 0);
    $c = new Client();
    $c->login($u, $pw);
    // أي مستخدم جديد بكلمة مرور مؤقتة: نغيّرها علشان يقدر يشتغل
    $me = $c->get('auth.me');
    if (!empty($me['data']['user']['must_change'])) {
        $new = $pw . 'x';
        $c->post('auth.change_password', ['old_password' => $pw, 'new_password' => $new]);
        $c->refresh();
        $pw = $new;
    }
    return [$c, $id ?: (int)($me['data']['user']['id'] ?? 0), $u, $pw];
}

// ملف PDF صغير صالح (صفحة واحدة) للرفع في الاختبارات
function t_pdf($text = 'HIH test')
{
    $objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', null,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    $stream = 'BT /F1 18 Tf 30 100 Td (' . preg_replace('/[()\\\\]/', '', $text) . ') Tj ET';
    $objs[3] = '<< /Length ' . strlen($stream) . " >>\nstream\n$stream\nendstream";
    $pdf = "%PDF-1.4\n";
    $off = [];
    foreach ($objs as $i => $o) {
        $off[] = strlen($pdf);
        $pdf .= ($i + 1) . " 0 obj\n$o\nendobj\n";
    }
    $x = strlen($pdf);
    $pdf .= "xref\n0 " . (count($objs) + 1) . "\n0000000000 65535 f \n";
    foreach ($off as $o) {
        $pdf .= sprintf("%010d 00000 n \n", $o);
    }
    $pdf .= "trailer\n<< /Size " . (count($objs) + 1) . " /Root 1 0 R >>\nstartxref\n$x\n%%EOF\n";
    $f = sys_get_temp_dir() . '/hih-t-' . bin2hex(random_bytes(4)) . '.pdf';
    file_put_contents($f, $pdf);
    T::$ctx['tmp_files'][] = $f;
    return $f;
}

function t_jpg()
{
    $im = imagecreatetruecolor(400, 300);
    imagefill($im, 0, 0, imagecolorallocate($im, 240, 240, 240));
    imagestring($im, 5, 40, 140, 'HIH signed scan ' . date('H:i:s'), imagecolorallocate($im, 0, 0, 0));
    $f = sys_get_temp_dir() . '/hih-t-' . bin2hex(random_bytes(4)) . '.jpg';
    imagejpeg($im, $f, 85);
    T::$ctx['tmp_files'][] = $f;
    return $f;
}

function t_file($content, $ext)
{
    $f = sys_get_temp_dir() . '/hih-t-' . bin2hex(random_bytes(4)) . '.' . $ext;
    file_put_contents($f, $content);
    T::$ctx['tmp_files'][] = $f;
    return $f;
}

// بيدوّر في مصفوفة صفوف على أول صف شرطه صح
function t_find($rows, callable $fn)
{
    foreach ((array)$rows as $r) {
        if (is_array($r) && $fn($r)) {
            return $r;
        }
    }
    return null;
}

// تشغيل طلبات في نفس اللحظة: كل عنصر [Client, 'POST'|'GET', action, data, multipart?]
// بيرجع نتايج بنفس الترتيب [ok, code, data, error, ms]
function t_parallel(array $jobs)
{
    $mh = curl_multi_init();
    $hs = [];
    foreach ($jobs as $i => $j) {
        $ch = $j[0]->prepare($j[1], $j[2], $j[3] ?? [], $j[4] ?? false);
        // curl_copy_handle مابينسخش الكوكيز اللي في الذاكرة: نحطها يدوي
        $jar = $j[0]->cookies();
        foreach ($jar as $line) {
            curl_setopt($ch, CURLOPT_COOKIELIST, $line);
        }
        curl_multi_add_handle($mh, $ch);
        $hs[$i] = $ch;
    }
    $t = microtime(true);
    do {
        $st = curl_multi_exec($mh, $running);
        if ($running) {
            curl_multi_select($mh, 0.2);
        }
    } while ($running && $st === CURLM_OK);
    $out = [];
    foreach ($hs as $i => $ch) {
        $resp = curl_multi_getcontent($ch);
        $hsz = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $j = json_decode(substr((string)$resp, $hsz), true);
        $out[$i] = ['ok' => is_array($j) && !empty($j['ok']), 'code' => $code, 'data' => $j['data'] ?? null, 'error' => $j['error'] ?? null,
            'ms' => curl_getinfo($ch, CURLINFO_TOTAL_TIME) * 1000];
        if ($code >= 500) {
            T::$ctx['server_errors'][] = $jobs[$i][2] . ' (متوازي) → ' . $code . ' ' . ($j['error'] ?? '');
        }
        curl_multi_remove_handle($mh, $ch);
    }
    curl_multi_close($mh);
    return $out;
}

// نسخة جديدة من نفس المستخدم بجلسة مستقلة (علشان الجلسة الواحدة في PHP بتقفل على نفسها)
function t_session($username, $password)
{
    $c = new Client();
    $c->login($username, $password);
    return $c;
}

// تشغيل أداة من tools/ (محليًا، أو جوه الحاوية لو اتحدد --exec) وإرجاع [كود الخروج، المخرجات]
function t_tool($script, array $args = [], $stdin = null)
{
    $cmd = T::$exec ? array_merge(T::$exec, ['php', 'tools/' . $script], $args) : array_merge([PHP_BINARY, T::$appDir . '/tools/' . $script], $args);
    $p = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, T::$appDir);
    if ($stdin !== null) {
        fwrite($pipes[0], $stdin);
    }
    fclose($pipes[0]);
    $out = stream_get_contents($pipes[1]) . stream_get_contents($pipes[2]);
    return [proc_close($p), $out];
}
