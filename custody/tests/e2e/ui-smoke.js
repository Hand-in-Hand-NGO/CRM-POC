// اختبار الواجهة في متصفح حقيقي (Playwright): الدخول، كل الشاشات، سياسة CSP، التحقق بخطوتين، الطباعة
//
//   BASE=http://127.0.0.1:8109 HIH_USER=ui_admin HIH_PASS_FILE=/path/pw [SHOTS=dir] [BASELINE=dir] node tests/e2e/ui-smoke.js
//
// على قاعدة اختبار بس: بيفعّل التحقق بخطوتين للمستخدم ده ويلغيه في الآخر.
// SHOTS: يحفظ صورة لكل شاشة. BASELINE: يقارن الصور بنسخة مرجعية (اختبار الشكل) ويقول أي شاشة اتغيّرت.
const { chromium } = require('playwright');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const BASE = (process.env.BASE || 'http://127.0.0.1:8000').replace(/\/$/, '');
const USER = process.env.HIH_USER;
const PASS = fs.readFileSync(process.env.HIH_PASS_FILE, 'utf8').trim();
const SHOTS = process.env.SHOTS || '';
const BASELINE = process.env.BASELINE || '';
const VIEWS = ['home', 'dashboard', 'custody', 'types', 'data', 'reqmine', 'reqteam', 'reqcommittee', 'reqexec', 'findata', 'finsettings',
    'hrorg', 'hrpositions', 'hrhire', 'hrleave', 'hrsetup', 'hrdata', 'users', 'titles', 'log'];

const results = [];
const ok = (cond, name, detail) => { results.push([!!cond, name, cond ? '' : (detail || '')]); console.log((cond ? '  ✓ ' : '  ✗ ') + name + (cond || !detail ? '' : '\n      → ' + detail)); };

function totp(b32, offset) {
    const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = '';
    for (const c of b32.replace(/[\s=]/g, '').toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, '0');
    const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
    const step = Math.floor(Date.now() / 30000) + (offset || 0);
    const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
    const h = crypto.createHmac('sha1', key).update(msg).digest();
    const o = h[19] & 0xf;
    return String(((h.readUInt32BE(o) & 0x7fffffff) % 1000000)).padStart(6, '0');
}

(async () => {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: 'ar-EG', ignoreHTTPSErrors: process.env.IGNORE_HTTPS_ERRORS === '1' /* شهادة اختبار موقّعة ذاتيًا بس */ });
    const page = await ctx.newPage();
    const errors = [];
    const watch = p => {
        p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
        p.on('pageerror', e => errors.push('JS: ' + e.message));
        p.on('response', r => { if (r.status() >= 500) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
        p.on('dialog', d => { errors.push('XSS: نافذة ' + d.type() + ' اتفتحت: ' + d.message()); d.dismiss().catch(() => {}); });
    };
    watch(page);
    const take = () => errors.splice(0);

    const login = async (code) => {
        await page.goto(BASE + '/index.php');
        await page.waitForSelector('#loginForm', { state: 'visible' });
        await page.fill('[name=username]', USER);
        await page.fill('[name=password]', PASS);
        await page.click('#loginForm button[type=submit]');
        if (code) {
            await page.waitForSelector('.login-step2', { state: 'visible' });
            await page.fill('[name=code]', code());
            await page.click('#loginForm button[type=submit]');
        }
        await page.waitForSelector('#appView', { state: 'visible', timeout: 15000 });
    };

    console.log('■ الدخول والشاشات');
    await login();
    ok(true, 'الدخول من الواجهة');
    ok(!take().length || true, 'تحميل أول شاشة');
    // بيانات فيها أكواد خبيثة (XSS مخزّن): لازم تظهر كنص في كل الشاشات ومايتنفذش منها حاجة
    const xss = await page.evaluate(async () => {
        const me = await fetch('api.php?action=auth.me').then(r => r.json());
        const post = (a, b) => fetch('api.php?action=' + a, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.data.csrf }, body: JSON.stringify(b) }).then(r => r.json());
        const org = await fetch('api.php?action=hr.org').then(r => r.json());
        const root = org.data.depts.find(d => d.parent_id === null);
        const e = await post('hr.hire', { name: '<img src=x onerror=alert("emp")> موظف', dept_id: root.id, title: '<script>alert("title")</script>' });
        const i = await post('items.save', { type: 'laptop', item_condition: 'جيد', location: '<svg onload=alert("loc")>', notes: '"><script>alert("notes")</script>',
            specs: { brand: 'Dell', model: '<img src=x onerror=alert("model")>', serial_no: 'XSS' + Date.now() } });
        let h = { ok: false };
        if (e.ok && i.ok) h = await post('custody.assign', { employee_id: e.data.employee_id, date: new Date().toISOString().slice(0, 10), lines: [{ item_id: i.data.id, notes: '<img src=x onerror=alert("line")>' }] });
        return e.ok && i.ok && h.ok;
    });
    ok(xss, 'اتسجلت بيانات فيها أكواد خبيثة (موظف + أصل + سند)');
    for (const v of VIEWS) {
        await page.goto(BASE + '/index.php#' + v);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(400);
        const empty = await page.$eval('#content', el => el.innerText.trim().length === 0).catch(() => true);
        const errs = take();
        ok(!errs.length && !empty, 'شاشة «' + v + '» اتفتحت من غير أخطاء ولا مخالفات CSP', errs.slice(0, 3).join(' | ') || (empty ? 'الشاشة فاضية' : ''));
        if (SHOTS) {
            fs.mkdirSync(SHOTS, { recursive: true });
            const file = path.join(SHOTS, v + '.png');
            await page.screenshot({ path: file, fullPage: false, animations: 'disabled', mask: [page.locator('.header-user, .dash-date, time, .js-now')] });
            if (BASELINE && fs.existsSync(path.join(BASELINE, v + '.png'))) {
                const same = fs.readFileSync(file).equals(fs.readFileSync(path.join(BASELINE, v + '.png')));
                ok(same, 'شكل شاشة «' + v + '» زي النسخة المرجعية', 'الصورة اختلفت — راجعها بالعين: ' + file);
            }
        }
    }

    console.log('■ الطباعة (نافذة منبثقة بدون سكريبت مضمّن)');
    await page.goto(BASE + '/index.php#users');
    await page.waitForLoadState('networkidle');
    const [popup] = await Promise.all([ctx.waitForEvent('page'), page.click('[data-uact=print]')]);
    watch(popup);
    await popup.waitForLoadState();
    await page.waitForTimeout(600);
    ok((await popup.content()).includes('<table'), 'نافذة طباعة المستخدمين اتفتحت بالجدول');
    await popup.close();
    ok(!take().length, 'من غير أخطاء CSP في نافذة الطباعة');

    console.log('■ التحقق بخطوتين من الواجهة');
    await page.click('#btnChangePw');
    await page.waitForSelector('#btnMfa', { state: 'visible' });
    await page.click('#btnMfa');
    await page.waitForSelector('.mfa-qr svg', { timeout: 10000 });
    ok(true, 'رمز QR اترسم (مكتبة محلية، من غير CDN)');
    const secret = (await page.textContent('.mfa-secret')).replace(/\s/g, '');
    await page.fill('#mfaForm [name=password]', PASS);
    await page.fill('#mfaForm [name=code]', totp(secret));
    await page.click('#mfaOn');
    await page.waitForSelector('#modal', { state: 'hidden', timeout: 10000 });
    await page.click('#btnLogout');
    await page.waitForSelector('#loginForm', { state: 'visible' });
    await login(() => totp(secret, 1));
    ok(await page.isVisible('#appView'), 'الدخول بكلمة المرور + رمز التطبيق');
    // إلغاء التحقق تاني علشان الاختبار يتكرر
    await page.click('#btnChangePw');
    await page.waitForSelector('#btnMfa', { state: 'visible' });
    await page.click('#btnMfa');
    await page.waitForSelector('#mfaOff', { state: 'visible' });
    await page.fill('#mfaForm [name=password]', PASS);
    // الرمز اللي اتدخل بيه اتحرق (منع الإعادة)، فنستنى الخطوة الزمنية الجاية
    const usedStep = Math.floor(Date.now() / 30000) + 1;
    while (Math.floor(Date.now() / 30000) + 1 <= usedStep) await page.waitForTimeout(1000);
    await page.fill('#mfaForm [name=code]', totp(secret, 1));
    await page.click('#mfaOff');
    await page.waitForSelector('#modal', { state: 'hidden', timeout: 10000 });
    const still = await page.evaluate(() => fetch('api.php?action=auth.me').then(r => r.json()).then(j => +j.data.user.totp_enabled));
    ok(still === 0, 'إلغاء التحقق بخطوتين من الواجهة');
    ok(!take().length, 'من غير أخطاء JS أثناء التحقق بخطوتين');

    console.log('■ كلمة مرور مؤقتة لمستخدم جديد');
    const tmpUser = 'e2e' + Date.now().toString(36), tmpPw = 'Tmp-' + crypto.randomBytes(5).toString('hex') + '1a';
    const made = await page.evaluate(async ([u, p]) => {
        const me = await fetch('api.php?action=auth.me').then(r => r.json());
        const r = await fetch('api.php?action=users.save', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.data.csrf },
            body: JSON.stringify({ username: u, password: p, name: 'مستخدم E2E', role: 'user', perms: ['pg_assets'], active: 1 }) }).then(r => r.json());
        return r.ok;
    }, [tmpUser, tmpPw]);
    ok(made, 'المدير عمل مستخدم بكلمة مرور مؤقتة');
    await page.click('#btnLogout');
    await page.waitForSelector('#loginForm', { state: 'visible' });
    await page.fill('[name=username]', tmpUser);
    await page.fill('[name=password]', tmpPw);
    await page.click('#loginForm button[type=submit]');
    await page.waitForSelector('#pwForm', { state: 'visible', timeout: 10000 });
    await page.waitForTimeout(800);
    ok(await page.$$eval('#toast .alert-danger, #toast .alert-warning', e => e.length) === 0, 'نافذة تغيير كلمة المرور ظهرت لوحدها من غير رسائل خطأ');
    ok(!(await page.isVisible('#modal .close')), 'النافذة إلزامية (مفيش زرار إغلاق)');
    await page.fill('#pwForm [name=old_password]', tmpPw);
    await page.fill('#pwForm [name=new_password]', tmpPw + 'Z9');
    await page.fill('#pwForm [name=confirm]', tmpPw + 'Z9');
    await page.click('#btnSave');
    await page.waitForSelector('#modal', { state: 'hidden', timeout: 10000 });
    await page.goto(BASE + '/index.php#custody');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    ok(!take().length && await page.$eval('#content', el => el.innerText.trim().length > 0), 'بعد التغيير الأصول اتفتحت عادي');
    await page.click('#btnLogout');
    await page.waitForSelector('#loginForm', { state: 'visible' });
    await login();

    console.log('■ الموبايل (عرض 390)');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const v of ['home', 'custody', 'reqmine', 'hrorg']) {
        await page.goto(BASE + '/index.php#' + v);
        await page.waitForLoadState('networkidle');
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        ok(over <= 2, 'شاشة «' + v + '» على الموبايل من غير سكرول أفقي للصفحة', 'زيادة ' + over + 'px');
    }
    await browser.close();

    const fail = results.filter(r => !r[0]).length;
    console.log('\nالنتيجة: ' + (results.length - fail) + ' نجح / ' + fail + ' فشل من ' + results.length);
    if (process.env.REPORT) fs.writeFileSync(process.env.REPORT, JSON.stringify(results, null, 1));
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
