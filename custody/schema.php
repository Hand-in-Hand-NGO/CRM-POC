<?php
// جداول قاعدة البيانات — تعمل على SQLite و MySQL.
// {PK} و {TBL} تُستبدل حسب نوع القاعدة في install_schema().

return [
    "CREATE TABLE IF NOT EXISTS meta (
        k VARCHAR(64) NOT NULL PRIMARY KEY,
        v TEXT
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS users (
        id {PK},
        username VARCHAR(64) NOT NULL UNIQUE,
        name VARCHAR(190) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(16) NOT NULL DEFAULT 'user',
        perms TEXT,
        employee_id INT,
        active INT NOT NULL DEFAULT 1,
        must_change INT NOT NULL DEFAULT 0,
        last_login VARCHAR(19),
        created_at VARCHAR(19) NOT NULL,
        email VARCHAR(190),
        titles TEXT,
        sess_ver INT NOT NULL DEFAULT 0,
        totp_secret TEXT,
        totp_enabled INT NOT NULL DEFAULT 0,
        totp_last INT NOT NULL DEFAULT 0,
        password_changed_at VARCHAR(19)
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS login_attempts (
        id {PK},
        username VARCHAR(64) NOT NULL,
        ip VARCHAR(64) NOT NULL,
        created_at VARCHAR(19) NOT NULL
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS job_titles (
        id {PK},
        name VARCHAR(100) NOT NULL,
        perms TEXT,
        sort INT NOT NULL DEFAULT 0,
        created_at VARCHAR(19) NOT NULL
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS employees (
        id {PK},
        code VARCHAR(64),
        name VARCHAR(190) NOT NULL,
        national_id VARCHAR(32),
        department VARCHAR(190),
        job_title VARCHAR(190),
        branch VARCHAR(190),
        phone VARCHAR(32),
        email VARCHAR(190),
        active INT NOT NULL DEFAULT 1,
        notes TEXT,
        created_at VARCHAR(19) NOT NULL,
        dept_id INT,
        is_manager INT NOT NULL DEFAULT 0,
        salary DECIMAL(12,2),
        social_ins DECIMAL(12,2),
        health_ins DECIMAL(12,2),
        hire_date VARCHAR(10),
        hr_status VARCHAR(32) NOT NULL DEFAULT 'نشط',
        hr_onboard TEXT,
        hr_offboard TEXT,
        is_team_lead INT NOT NULL DEFAULT 0,
        team_lead_id INT
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS employee_contracts (
        id {PK},
        employee_id INT NOT NULL,
        kind VARCHAR(32) NOT NULL,
        start_date VARCHAR(10) NOT NULL,
        end_date VARCHAR(10),
        notes TEXT,
        file VARCHAR(255),
        file_name VARCHAR(190),
        mime VARCHAR(64),
        size INT,
        uploaded_by INT,
        uploaded_at VARCHAR(19) NOT NULL
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS employee_docs (
        id {PK},
        employee_id INT NOT NULL,
        kind VARCHAR(64) NOT NULL,
        title VARCHAR(190),
        expires_on VARCHAR(10),
        notes TEXT,
        file VARCHAR(255),
        file_name VARCHAR(190),
        mime VARCHAR(64),
        size INT,
        uploaded_by INT,
        uploaded_at VARCHAR(19) NOT NULL
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS employee_evaluations (
        id {PK},
        employee_id INT NOT NULL,
        year INT NOT NULL,
        pct DECIMAL(5,2) NOT NULL,
        notes TEXT,
        rated_by INT,
        rated_at VARCHAR(19) NOT NULL
    ){TBL}",

    "CREATE UNIQUE INDEX idx_eval_emp_year ON employee_evaluations (employee_id, year)",

    "CREATE TABLE IF NOT EXISTS employee_incentives (
        id {PK},
        employee_id INT NOT NULL,
        month VARCHAR(7) NOT NULL,
        amount DECIMAL(12,2) NOT NULL,
        reason VARCHAR(255),
        created_by INT,
        created_at VARCHAR(19) NOT NULL
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS departments (
        id {PK},
        name VARCHAR(190) NOT NULL,
        parent_id INT,
        color VARCHAR(16),
        sort INT NOT NULL DEFAULT 0,
        created_at VARCHAR(19) NOT NULL
    ){TBL}",

    // وظيفة جاري التعيين: مكان في الهيكل (إدارة + مسمى) لسه مالوش موظف. بتتشال أول ما حد يتعيّن عليها
    "CREATE TABLE IF NOT EXISTS positions (
        id {PK},
        dept_id INT NOT NULL,
        title VARCHAR(190) NOT NULL,
        is_manager INT NOT NULL DEFAULT 0,
        notes TEXT,
        created_by INT,
        created_at VARCHAR(19) NOT NULL
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS categories (
        id {PK},
        name VARCHAR(190) NOT NULL UNIQUE
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS items (
        id {PK},
        code VARCHAR(64) NOT NULL UNIQUE,
        type VARCHAR(16) NOT NULL DEFAULT 'laptop',
        category_id INT,
        name VARCHAR(190) NOT NULL,
        brand VARCHAR(190),
        model VARCHAR(190),
        serial_no VARCHAR(190),
        purchase_date VARCHAR(10),
        value DECIMAL(12,2),
        item_condition VARCHAR(32) NOT NULL DEFAULT 'جيد',
        status VARCHAR(32) NOT NULL DEFAULT 'المخزن',
        location VARCHAR(190),
        useful_life_months INT,
        specs TEXT,
        notes TEXT,
        created_at VARCHAR(19) NOT NULL,
        linked_sim_id INT,
        status_at VARCHAR(19)
    ){TBL}",

    // أنواع الأصناف وحقول كل نوع، بتتعدّل من صفحة "إعدادات الأصناف". types.json هو البداية بس
    "CREATE TABLE IF NOT EXISTS item_types (
        id {PK},
        type_key VARCHAR(32) NOT NULL UNIQUE,
        def MEDIUMTEXT NOT NULL,
        sort INT NOT NULL DEFAULT 0,
        created_at VARCHAR(19) NOT NULL,
        updated_at VARCHAR(19)
    ){TBL}",

    // سند تسليم (out) أو سند مرتجع (in) — يجمع عدة أصناف ويوقّعه الموظف إلكترونيًا
    "CREATE TABLE IF NOT EXISTS handovers (
        id {PK},
        doc_no VARCHAR(32),
        type VARCHAR(8) NOT NULL,
        employee_id INT NOT NULL,
        doc_date VARCHAR(10) NOT NULL,
        notes TEXT,
        created_by INT,
        created_at VARCHAR(19) NOT NULL,
        token VARCHAR(64) NOT NULL UNIQUE,
        ack_at VARCHAR(19),
        ack_name VARCHAR(190),
        ack_ip VARCHAR(64),
        ack_agent VARCHAR(255),
        ack_signature MEDIUMTEXT,
        paper_scan_id INT,
        paper_signed_on VARCHAR(10)
    ){TBL}",

    // الإقرار الورقي الموقّع (Scan) لكل سند، بكل إصداراته. الإصدار الحالي هو handovers.paper_scan_id
    // توثيق ورقي بواسطة المستخدم اللي رفعه، مش توقيع إلكتروني ولا تحقق آلي من التوقيع
    "CREATE TABLE IF NOT EXISTS handover_scans (
        id {PK},
        handover_id INT NOT NULL,
        employee_id INT NOT NULL,
        version INT NOT NULL,
        signed_on VARCHAR(10) NOT NULL,
        notes TEXT,
        reason TEXT,
        dir VARCHAR(255) NOT NULL,
        source VARCHAR(8) NOT NULL,
        pages INT,
        pdf_size INT NOT NULL,
        pdf_sha256 VARCHAR(64) NOT NULL,
        originals TEXT NOT NULL,
        snapshot MEDIUMTEXT NOT NULL,
        uploaded_by INT NOT NULL,
        uploaded_at VARCHAR(19) NOT NULL,
        replaced_by INT,
        replaced_at VARCHAR(19)
    ){TBL}",

    // كل صنف في عهدة موظف: من سند تسليم حتى سند مرتجع
    "CREATE TABLE IF NOT EXISTS custody (
        id {PK},
        item_id INT NOT NULL,
        employee_id INT NOT NULL,
        out_handover_id INT NOT NULL,
        in_handover_id INT,
        assigned_at VARCHAR(10) NOT NULL,
        condition_out VARCHAR(32),
        notes_out TEXT,
        returned_at VARCHAR(10),
        condition_in VARCHAR(32),
        notes_in TEXT,
        return_status VARCHAR(32)
    ){TBL}",

    "CREATE TABLE IF NOT EXISTS activity_log (
        id {PK},
        user_id INT,
        action VARCHAR(64) NOT NULL,
        entity VARCHAR(32),
        entity_id INT,
        details TEXT,
        created_at VARCHAR(19) NOT NULL,
        impersonator_id INT
    ){TBL}",

    // طلبات الصيانة اللي الموظف بيبعتها من "عهدتي" لمسؤول العهد
    "CREATE TABLE IF NOT EXISTS maintenance_requests (
        id {PK},
        item_id INT NOT NULL,
        employee_id INT NOT NULL,
        custody_id INT,
        requested_by INT,
        problem TEXT NOT NULL,
        category VARCHAR(100),
        priority VARCHAR(16) NOT NULL DEFAULT 'عادي',
        status VARCHAR(16) NOT NULL DEFAULT 'new',
        response TEXT,
        fault TEXT,
        expected_days INT,
        started_at VARCHAR(19),
        handled_by INT,
        manager_user_id INT,
        manager_at VARCHAR(19),
        manager_note TEXT,
        committee_user_id INT,
        committee_at VARCHAR(19),
        committee_note TEXT,
        assigned_to INT,
        rejected_by INT,
        rejected_stage VARCHAR(16),
        created_at VARCHAR(19) NOT NULL,
        updated_at VARCHAR(19),
        closed_at VARCHAR(19)
    ){TBL}",

    // نظام المشتريات والمصروفات: طلب شراء (purchase) أو استرداد مصروفات (expense)
    // الدورة: موافقة المدير المباشر ← قرار اللجنة (عضو واحد يوافق ويسند لمنفّذ assigned_to) ← تم التنفيذ. طلب الشراء ممكن يتربط بطلب صيانة (قطع غيار)
    "CREATE TABLE IF NOT EXISTS purchase_requests (
        id {PK},
        req_no VARCHAR(20) NOT NULL,
        kind VARCHAR(16) NOT NULL DEFAULT 'purchase',
        category VARCHAR(100),
        employee_id INT,
        user_id INT NOT NULL,
        maint_id INT,
        purpose TEXT NOT NULL,
        needed_by VARCHAR(10),
        status VARCHAR(16) NOT NULL DEFAULT 'manager',
        manager_user_id INT,
        manager_at VARCHAR(19),
        manager_note TEXT,
        committee_user_id INT,
        committee_at VARCHAR(19),
        committee_note TEXT,
        assigned_to INT,
        done_by INT,
        done_at VARCHAR(19),
        done_note TEXT,
        rejected_by INT,
        rejected_at VARCHAR(19),
        reject_reason TEXT,
        rejected_stage VARCHAR(16),
        created_at VARCHAR(19) NOT NULL,
        updated_at VARCHAR(19)
    ){TBL}",
    "CREATE TABLE IF NOT EXISTS purchase_request_items (
        id {PK},
        request_id INT NOT NULL,
        description VARCHAR(500) NOT NULL,
        qty DECIMAL(12,2) NOT NULL DEFAULT 1,
        unit VARCHAR(40),
        est_price DECIMAL(14,2),
        spent_on VARCHAR(10),
        notes VARCHAR(500)
    ){TBL}",
    "CREATE TABLE IF NOT EXISTS purchase_request_files (
        id {PK},
        request_id INT NOT NULL,
        item_id INT,
        file VARCHAR(255) NOT NULL,
        file_name VARCHAR(190),
        mime VARCHAR(64),
        size INT,
        uploaded_by INT,
        uploaded_at VARCHAR(19) NOT NULL
    ){TBL}",
    "CREATE INDEX idx_pr_files ON purchase_request_files (request_id)",
    "CREATE INDEX idx_pr_status ON purchase_requests (status)",
    "CREATE INDEX idx_pr_emp ON purchase_requests (employee_id)",
    "CREATE INDEX idx_pr_items ON purchase_request_items (request_id)",
    "CREATE INDEX idx_custody_emp ON custody (employee_id)",
    "CREATE UNIQUE INDEX idx_users_employee ON users (employee_id)",
    "CREATE INDEX idx_maint_status ON maintenance_requests (status)",
    "CREATE INDEX idx_custody_item ON custody (item_id)",
    "CREATE INDEX idx_handover_emp ON handovers (employee_id)",
    "CREATE UNIQUE INDEX idx_scans_version ON handover_scans (handover_id, version)",
    // الشريحة الواحدة تُربط بماكينة POS واحدة فقط
    "CREATE UNIQUE INDEX idx_items_linked_sim ON items (linked_sim_id)",
    "CREATE INDEX idx_login_attempts ON login_attempts (username, ip, created_at)",
    "CREATE INDEX idx_login_attempts_ip ON login_attempts (ip, created_at)",
    "CREATE INDEX idx_log_created ON activity_log (created_at)",
];
