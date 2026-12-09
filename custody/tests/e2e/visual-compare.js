// مقارنة الشكل بين نسختين من السيستم (اختبار انحدار بصري): نفس الشاشات بنفس البيانات، صورة من كل نسخة
//
//   OLD=http://127.0.0.1:8121 NEW=http://127.0.0.1:8122 HIH_USER=admin HIH_PASS_FILE=/path/pw OUT=dir node tests/e2e/visual-compare.js
//
// بيحفظ لكل شاشة old/new.png، والمقارنة بالبكسل بتتعمل بـ tests/e2e/visual-diff.py
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = process.env.OUT || 'visual';
const USER = process.env.HIH_USER;
const PASS = fs.readFileSync(process.env.HIH_PASS_FILE, 'utf8').trim();
const VIEWS = (process.env.VIEWS || 'login,home,dashboard,custody,types,data,reqmine,reqteam,reqcommittee,reqexec,findata,finsettings,hrorg,hrpositions,hrhire,hrleave,hrsetup,hrdata,users,titles,log').split(',');

(async () => {
    const browser = await chromium.launch();
    for (const [tag, base] of [['old', process.env.OLD], ['new', process.env.NEW]]) {
        const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: 'ar-EG', deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        // نفس اليوم والساعة في النسختين علشان التواريخ اللي على الشاشة
        await page.addInitScript(() => { const fixed = new Date('2026-12-09T10:00:00').getTime(); const D = Date; window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }; });
        fs.mkdirSync(path.join(OUT, tag), { recursive: true });
        await page.goto(base + '/index.php');
        await page.waitForSelector('#loginForm', { state: 'visible' });
        if (VIEWS.includes('login')) await page.screenshot({ path: path.join(OUT, tag, 'login.png'), animations: 'disabled' });
        await page.fill('[name=username]', USER);
        await page.fill('[name=password]', PASS);
        await page.click('#loginForm button[type=submit]');
        await page.waitForSelector('#appView', { state: 'visible' });
        for (const v of VIEWS.filter(x => x !== 'login')) {
            await page.goto(base + '/index.php#' + v);
            await page.waitForLoadState('networkidle');
            await page.waitForTimeout(500);
            await page.screenshot({ path: path.join(OUT, tag, v + '.png'), animations: 'disabled', caret: 'hide' });
        }
        await ctx.close();
    }
    await browser.close();
    console.log('saved to ' + OUT);
})().catch(e => { console.error(e); process.exit(2); });
