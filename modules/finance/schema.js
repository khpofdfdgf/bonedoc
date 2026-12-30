// Bảng riêng của module finance (tiền tố fin_).
module.exports = function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS fin_seq(name TEXT PRIMARY KEY, value INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS fin_settings(key TEXT PRIMARY KEY, value TEXT);

  CREATE TABLE IF NOT EXISTS fin_price_history(
    id INTEGER PRIMARY KEY, service_id INTEGER NOT NULL REFERENCES services(id),
    old_price INTEGER, new_price INTEGER, old_bhyt_price INTEGER, new_bhyt_price INTEGER,
    changed_by INTEGER, changed_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS fin_price_lists(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    audience TEXT NOT NULL DEFAULT 'self',   -- self | bhyt | private | foreign | vip
    valid_from TEXT, valid_to TEXT, active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS fin_price_list_items(
    list_id INTEGER NOT NULL REFERENCES fin_price_lists(id), service_id INTEGER NOT NULL REFERENCES services(id),
    price INTEGER NOT NULL, PRIMARY KEY(list_id, service_id));

  -- Ca thu ngân. Ca đã chốt không được sửa (trigger).
  CREATE TABLE IF NOT EXISTS fin_shifts(
    id INTEGER PRIMARY KEY, counter TEXT NOT NULL DEFAULT 'Q1', cashier_id INTEGER NOT NULL REFERENCES users(id),
    opened_at TEXT NOT NULL, opening_cash INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open',      -- open | closed
    closed_at TEXT, expected_cash INTEGER, counted_cash INTEGER, diff INTEGER, explanation TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_fin_shift_open_counter ON fin_shifts(counter) WHERE status = 'open';
  CREATE TRIGGER IF NOT EXISTS fin_shift_closed_lock BEFORE UPDATE ON fin_shifts WHEN OLD.status = 'closed'
    BEGIN SELECT RAISE(ABORT, 'fin_shifts: ca đã chốt không được sửa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_shift_no_delete BEFORE DELETE ON fin_shifts BEGIN SELECT RAISE(ABORT, 'fin_shifts: không xóa'); END;

  CREATE TABLE IF NOT EXISTS fin_approvals(
    id INTEGER PRIMARY KEY, type TEXT NOT NULL,   -- discount | expense | waive | refund_advance | adjust
    amount INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL, ref_type TEXT, ref_id INTEGER,
    status TEXT NOT NULL DEFAULT 'pending',       -- pending | approved | rejected
    requested_by INTEGER NOT NULL, decided_by INTEGER, decided_at TEXT, decision_note TEXT, used_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);

  -- Phiếu thu viện phí (mã BK, số liên tục theo loại/quầy/năm). Số tiền không sửa sau khi tạo.
  CREATE TABLE IF NOT EXISTS fin_receipts(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, visit_id INTEGER NOT NULL REFERENCES visits(id),
    patient_id INTEGER NOT NULL REFERENCES patients(id), branch_id INTEGER DEFAULT 1,
    shift_id INTEGER REFERENCES fin_shifts(id), counter TEXT NOT NULL DEFAULT 'Q1', cashier_id INTEGER NOT NULL,
    subtotal INTEGER NOT NULL, bhyt_pay INTEGER NOT NULL DEFAULT 0, patient_gross INTEGER NOT NULL,
    discount INTEGER NOT NULL DEFAULT 0, discount_reason TEXT, discount_approval_id INTEGER,
    patient_due INTEGER NOT NULL, copay_share REAL, bhyt_note TEXT,
    debt_flag INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',   -- active | cancelled
    cancel_reason TEXT, cancelled_by INTEGER, printed_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_fin_receipts_visit ON fin_receipts(visit_id);
  CREATE INDEX IF NOT EXISTS ix_fin_receipts_day ON fin_receipts(substr(created_at,1,10));
  CREATE TABLE IF NOT EXISTS fin_receipt_items(
    id INTEGER PRIMARY KEY, receipt_id INTEGER NOT NULL REFERENCES fin_receipts(id), kind TEXT NOT NULL,  -- service | drug
    ref_id INTEGER NOT NULL, code TEXT, name TEXT NOT NULL, unit TEXT, qty REAL NOT NULL, unit_price INTEGER NOT NULL,
    amount INTEGER NOT NULL, bhyt_base INTEGER NOT NULL DEFAULT 0, bhyt_pay INTEGER NOT NULL DEFAULT 0, patient_amount INTEGER NOT NULL,
    vat_rate REAL, bhyt_code TEXT, active INTEGER NOT NULL DEFAULT 1);
  CREATE INDEX IF NOT EXISTS ix_fin_items_ref ON fin_receipt_items(kind, ref_id);
  CREATE TABLE IF NOT EXISTS fin_bhyt_checks(
    id INTEGER PRIMARY KEY, visit_id INTEGER NOT NULL, card_no TEXT, valid INTEGER, warnings TEXT, lookup_code TEXT,
    mode TEXT DEFAULT 'mock', checked_at TEXT, checked_by INTEGER);

  -- Thanh toán / hoàn tiền (chỉ thêm). voucher_no: PT (thu) hoặc PC (chi).
  CREATE TABLE IF NOT EXISTS fin_payments(
    id INTEGER PRIMARY KEY, voucher_no TEXT UNIQUE NOT NULL, receipt_id INTEGER REFERENCES fin_receipts(id),
    kind TEXT NOT NULL DEFAULT 'pay',          -- pay | refund
    method TEXT NOT NULL,                      -- cash | transfer | qr | card | advance
    amount INTEGER NOT NULL, tendered INTEGER, change_amt INTEGER, ref_code TEXT, bank TEXT,
    card_last4 TEXT, card_auth TEXT, pos_fee INTEGER DEFAULT 0, shift_id INTEGER, cashier_id INTEGER,
    memo TEXT, created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_fin_pay_receipt ON fin_payments(receipt_id);
  CREATE TRIGGER IF NOT EXISTS fin_pay_no_update BEFORE UPDATE ON fin_payments BEGIN SELECT RAISE(ABORT, 'fin_payments: chỉ thêm, không sửa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_pay_no_delete BEFORE DELETE ON fin_payments BEGIN SELECT RAISE(ABORT, 'fin_payments: chỉ thêm, không xóa'); END;

  CREATE TABLE IF NOT EXISTS fin_refunds(
    id INTEGER PRIMARY KEY, receipt_id INTEGER NOT NULL REFERENCES fin_receipts(id), amount INTEGER NOT NULL, method TEXT NOT NULL,
    reason TEXT NOT NULL, item_ids TEXT, needs_special INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'requested',  -- requested | approved | rejected | paid
    requested_by INTEGER NOT NULL, approved_by INTEGER, approved_at TEXT, decision_note TEXT,
    paid_by INTEGER, paid_at TEXT, payment_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);

  CREATE TABLE IF NOT EXISTS fin_advances(
    id INTEGER PRIMARY KEY, voucher_no TEXT UNIQUE NOT NULL, patient_id INTEGER NOT NULL REFERENCES patients(id), visit_id INTEGER,
    amount INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, refunded INTEGER NOT NULL DEFAULT 0,
    method TEXT NOT NULL, ref_code TEXT, shift_id INTEGER, note TEXT, created_by INTEGER, created_at TEXT NOT NULL);

  CREATE TABLE IF NOT EXISTS fin_debt_waivers(
    id INTEGER PRIMARY KEY, receipt_id INTEGER NOT NULL REFERENCES fin_receipts(id), amount INTEGER NOT NULL, reason TEXT NOT NULL,
    approval_id INTEGER, approved_by INTEGER, created_by INTEGER, created_at TEXT NOT NULL);

  -- Đối soát (NT-2): thanh toán/tạm ứng CK/QR nhập tay ở trạng thái pending cho đến khi kế toán/quản lý KHÁC người nhập xác nhận.
  -- Không có dòng đối soát = đã hiệu lực (tiền mặt, thẻ, trừ tạm ứng). source: manual | webhook (có chữ ký HMAC).
  CREATE TABLE IF NOT EXISTS fin_recon(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('payment','advance')), ref_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected')),
    source TEXT NOT NULL DEFAULT 'manual', tx_ref TEXT, entered_by INTEGER, entered_at TEXT,
    decided_by INTEGER, decided_at TEXT, note TEXT, UNIQUE(kind, ref_id));
  -- Chế độ xem dành cho module khác đọc doanh thu: loại bỏ khoản CK/QR chờ đối soát hoặc bị từ chối.
  CREATE VIEW IF NOT EXISTS fin_payments_effective AS SELECT p.* FROM fin_payments p
    WHERE NOT EXISTS (SELECT 1 FROM fin_recon x WHERE x.kind = 'payment' AND x.ref_id = p.id AND x.status <> 'confirmed');
  CREATE TABLE IF NOT EXISTS fin_bank_tx(
    id INTEGER PRIMARY KEY, tx_ref TEXT UNIQUE NOT NULL, amount INTEGER NOT NULL, content TEXT, account TEXT, occurred_at TEXT,
    status TEXT NOT NULL,                      -- matched | unmatched
    receipt_id INTEGER, payment_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);

  -- Sổ quỹ: chỉ thêm. Sai sót sửa bằng bút toán đảo/điều chỉnh có duyệt.
  CREATE TABLE IF NOT EXISTS fin_cashbook(
    id INTEGER PRIMARY KEY, code TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('thu','chi')),
    fund TEXT NOT NULL CHECK(fund IN ('cash','bank')), counter TEXT, category TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount > 0), ref_type TEXT, ref_id INTEGER, shift_id INTEGER,
    occurred_at TEXT NOT NULL, memo TEXT, approval_id INTEGER, created_by INTEGER);
  CREATE INDEX IF NOT EXISTS ix_fin_cb_day ON fin_cashbook(substr(occurred_at,1,10));
  CREATE TRIGGER IF NOT EXISTS fin_cb_no_update BEFORE UPDATE ON fin_cashbook BEGIN SELECT RAISE(ABORT, 'fin_cashbook: chỉ thêm, không sửa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_cb_no_delete BEFORE DELETE ON fin_cashbook BEGIN SELECT RAISE(ABORT, 'fin_cashbook: chỉ thêm, không xóa'); END;

  -- Hóa đơn điện tử. Đã có số (phát hành) thì nội dung bất biến; chỉ điều chỉnh/thay thế/hủy bằng hóa đơn/biên bản mới.
  CREATE TABLE IF NOT EXISTS fin_invoices(
    id INTEGER PRIMARY KEY, receipt_id INTEGER REFERENCES fin_receipts(id),
    form_no TEXT NOT NULL DEFAULT '1', symbol TEXT NOT NULL, number INTEGER,
    kind TEXT NOT NULL DEFAULT 'original',     -- original | replacement | adjustment
    ref_invoice_id INTEGER, ref_symbol TEXT, ref_number INTEGER, ref_date TEXT, reason TEXT, minutes TEXT,
    state TEXT NOT NULL DEFAULT 'draft',       -- draft | issued | cancelled | replaced
    seller_name TEXT, seller_tax_code TEXT, seller_address TEXT,
    buyer_name TEXT, buyer_org TEXT, buyer_tax_code TEXT, buyer_address TEXT, buyer_email TEXT,
    payment_method TEXT, total INTEGER NOT NULL DEFAULT 0, vat_amount INTEGER NOT NULL DEFAULT 0, issued_at TEXT,
    provider TEXT DEFAULT 'mock', provider_status TEXT DEFAULT 'none',   -- none | accepted | pending_retry
    provider_attempts INTEGER DEFAULT 0, provider_error TEXT, cqt_code TEXT, lookup_code TEXT, xml TEXT,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(symbol, number));
  CREATE TABLE IF NOT EXISTS fin_invoice_lines(
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES fin_invoices(id), stt INTEGER,
    line_type TEXT NOT NULL DEFAULT 'goods',   -- goods | discount
    name TEXT NOT NULL, unit TEXT, qty REAL, unit_price REAL, amount INTEGER NOT NULL, vat_rate REAL, vat_amount INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS fin_invoice_events(
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL, action TEXT NOT NULL, reason TEXT, minutes TEXT, by_user INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP);
  -- Dấu vết tự phát hành theo phiếu thu: một phiếu chỉ tự phát hành một lần, kể cả khi event/retry lặp lại.
  CREATE TABLE IF NOT EXISTS fin_invoice_auto(
    receipt_id INTEGER PRIMARY KEY REFERENCES fin_receipts(id),
    invoice_id INTEGER REFERENCES fin_invoices(id),
    trigger TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TRIGGER IF NOT EXISTS fin_inv_no_delete BEFORE DELETE ON fin_invoices BEGIN SELECT RAISE(ABORT, 'fin_invoices: không xóa hóa đơn'); END;
  CREATE TRIGGER IF NOT EXISTS fin_inv_immutable BEFORE UPDATE ON fin_invoices
    WHEN OLD.number IS NOT NULL AND (NEW.symbol IS NOT OLD.symbol OR NEW.number IS NOT OLD.number OR NEW.total IS NOT OLD.total
      OR NEW.vat_amount IS NOT OLD.vat_amount OR NEW.buyer_name IS NOT OLD.buyer_name OR NEW.buyer_org IS NOT OLD.buyer_org
      OR NEW.buyer_tax_code IS NOT OLD.buyer_tax_code OR NEW.buyer_address IS NOT OLD.buyer_address OR NEW.seller_tax_code IS NOT OLD.seller_tax_code
      OR NEW.issued_at IS NOT OLD.issued_at OR NEW.receipt_id IS NOT OLD.receipt_id OR NEW.kind IS NOT OLD.kind OR NEW.form_no IS NOT OLD.form_no)
    BEGIN SELECT RAISE(ABORT, 'fin_invoices: hóa đơn đã phát hành không được sửa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_invl_lock_u BEFORE UPDATE ON fin_invoice_lines
    WHEN EXISTS(SELECT 1 FROM fin_invoices WHERE id = OLD.invoice_id AND number IS NOT NULL)
    BEGIN SELECT RAISE(ABORT, 'fin_invoice_lines: hóa đơn đã phát hành không được sửa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_invl_lock_d BEFORE DELETE ON fin_invoice_lines
    WHEN EXISTS(SELECT 1 FROM fin_invoices WHERE id = OLD.invoice_id AND number IS NOT NULL)
    BEGIN SELECT RAISE(ABORT, 'fin_invoice_lines: hóa đơn đã phát hành không được sửa'); END;
  `);
  // Cột bổ sung cho CSDL đã tạo từ phiên bản trước.
  const addCol = (table, col, ddl) => { if (!db.all(`PRAGMA table_info(${table})`).some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`); };
  addCol('fin_receipts', 'copay_source', 'TEXT');              // card | default | override
  addCol('fin_receipts', 'copay_override_reason', 'TEXT');
  addCol('fin_receipts', 'copay_override_by', 'INTEGER');
  addCol('fin_bank_tx', 'source', "TEXT NOT NULL DEFAULT 'manual'");
  // Đợt 2: phạm vi khu vực. Dữ liệu cũ mặc định chi nhánh 1 (đang ở khu vực 1). fin_receipts đã có branch_id từ đầu.
  addCol('fin_shifts', 'branch_id', 'INTEGER NOT NULL DEFAULT 1');
  addCol('fin_cashbook', 'branch_id', 'INTEGER NOT NULL DEFAULT 1');
  addCol('fin_cashbook', 'cost_center', 'TEXT');           // trung tâm chi phí (TC-25)
  addCol('fin_advances', 'branch_id', 'INTEGER NOT NULL DEFAULT 1');
  addCol('fin_payments', 'branch_id', 'INTEGER NOT NULL DEFAULT 1');
  addCol('fin_invoices', 'branch_id', 'INTEGER NOT NULL DEFAULT 1');
  addCol('fin_invoices', 'source', 'TEXT');                // hóa đơn cho nguồn ngoài phiếu thu, vd. partner_order
  addCol('fin_invoices', 'source_id', 'INTEGER');
  addCol('fin_invoices', 'provider_invoice_id', 'TEXT');
  addCol('fin_invoices', 'pdf_base64', 'TEXT');
  addCol('fin_invoices', 'email_sent_at', 'TEXT');
  addCol('fin_invoices', 'email_error', 'TEXT');
  db.exec(`
  CREATE INDEX IF NOT EXISTS ix_fin_invoices_source ON fin_invoices(source, source_id);
  CREATE INDEX IF NOT EXISTS ix_fin_receipts_branch ON fin_receipts(branch_id);
  -- Liên kết công khai có thời hạn để người mua xem hóa đơn (chỉ lưu băm token).
  CREATE TABLE IF NOT EXISTS fin_invoice_shares(
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES fin_invoices(id), token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, created_by INTEGER);

  -- Đối soát thu hộ (COD): mỗi dòng là một đơn giao trong phiếu nộp tiền của người giao (cod_handovers, bảng dùng chung).
  CREATE TABLE IF NOT EXISTS fin_cod_items(
    id INTEGER PRIMARY KEY, handover_id INTEGER NOT NULL REFERENCES cod_handovers(id), delivery_id INTEGER NOT NULL,
    expected INTEGER NOT NULL DEFAULT 0, received INTEGER, flag TEXT,   -- flag: ok | not_delivered | duplicate | missing | short | over
    at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(handover_id, delivery_id));
  -- Mã giảm giá đã dùng qua dịch vụ voucher của CRM (CRM là nguồn voucher duy nhất; fin_vouchers chỉ còn là mã cũ).
  CREATE TABLE IF NOT EXISTS fin_voucher_redeems(
    id INTEGER PRIMARY KEY, receipt_id INTEGER NOT NULL REFERENCES fin_receipts(id), source TEXT NOT NULL DEFAULT 'crm',
    code TEXT NOT NULL, use_id INTEGER, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'redeemed',   -- redeemed | voided
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, voided_at TEXT, void_reason TEXT);
  -- Liên kết thanh toán trực tuyến (TC-28). token chỉ lưu băm SHA-256.
  CREATE TABLE IF NOT EXISTS fin_pay_links(
    id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, receipt_id INTEGER NOT NULL REFERENCES fin_receipts(id), amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | paid | expired | cancelled
    provider TEXT NOT NULL DEFAULT 'mock', expires_at TEXT NOT NULL, created_by INTEGER, created_at TEXT NOT NULL,
    paid_at TEXT, tx_ref TEXT, payment_id INTEGER, auto_invoice_id INTEGER, note TEXT);
  CREATE INDEX IF NOT EXISTS ix_fin_pay_links_receipt ON fin_pay_links(receipt_id);
  `);
};
