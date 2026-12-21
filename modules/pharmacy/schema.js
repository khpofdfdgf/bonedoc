// Bảng riêng của module pharmacy (tiền tố ph_). Chứng từ kho/tiền là append-only (trigger chặn sửa/xóa).
const IMMUTABLE = ['ph_stock_ledger', 'ph_controlled_log', 'ph_controlled_checks', 'ph_receipts', 'ph_receipt_items',
  'ph_dispenses', 'ph_dispense_items', 'ph_payments', 'ph_payment_alloc', 'ph_contract_versions', 'ph_adjustments',
  'ph_sales', 'ph_sale_items', 'ph_returns', 'ph_supplier_prices', 'ph_po_revisions', 'ph_supplier_return_items'];

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS ph_config(key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE IF NOT EXISTS ph_suppliers(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, tax_code TEXT UNIQUE,
    address TEXT, contact TEXT, phone TEXT, email TEXT, payment_days INTEGER DEFAULT 30,
    license_no TEXT, license_expiry TEXT, rating INTEGER, active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);

  -- Tồn theo lô. qty_on_hand chỉ đổi qua hàm move() (luôn kèm một dòng thẻ kho).
  CREATE TABLE IF NOT EXISTS ph_batches(
    id INTEGER PRIMARY KEY, drug_id INTEGER NOT NULL REFERENCES drugs(id), branch_id INTEGER NOT NULL REFERENCES branches(id),
    batch_no TEXT NOT NULL, mfg_date TEXT, expiry_date TEXT NOT NULL,
    qty_on_hand REAL NOT NULL DEFAULT 0 CHECK(qty_on_hand >= 0), unit_cost REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ok',            -- ok | locked (khóa/biệt trữ); hết hạn tính theo ngày
    lock_reason TEXT, receipt_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(drug_id, branch_id, batch_no));
  CREATE INDEX IF NOT EXISTS ix_ph_batches_fefo ON ph_batches(drug_id, branch_id, expiry_date);

  -- Thẻ kho
  CREATE TABLE IF NOT EXISTS ph_stock_ledger(
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, branch_id INTEGER NOT NULL, drug_id INTEGER NOT NULL, batch_id INTEGER NOT NULL,
    type TEXT NOT NULL,        -- receipt | dispense | transfer_out | transfer_in | transfer_return | destroy | adjust | stocktake
    qty_change REAL NOT NULL, balance_after REAL NOT NULL,   -- số dư của lô sau giao dịch
    doc_type TEXT, doc_id INTEGER, user_id INTEGER, note TEXT);
  CREATE INDEX IF NOT EXISTS ix_ph_ledger_drug ON ph_stock_ledger(drug_id, branch_id, id);

  -- Sổ theo dõi thuốc gây nghiện/hướng thần/tiền chất
  CREATE TABLE IF NOT EXISTS ph_controlled_log(
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, branch_id INTEGER NOT NULL, drug_id INTEGER NOT NULL, batch_id INTEGER NOT NULL,
    batch_no TEXT, expiry_date TEXT, type TEXT NOT NULL, doc_type TEXT, doc_id INTEGER, rx_code TEXT,
    recipient_name TEXT, recipient_doc TEXT, recipient_address TEXT,
    qty_in REAL DEFAULT 0, qty_out REAL DEFAULT 0, balance REAL NOT NULL,   -- số dư tổng của thuốc tại chi nhánh
    user_id INTEGER, second_user_id INTEGER, note TEXT);
  CREATE TABLE IF NOT EXISTS ph_controlled_checks(
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, check_date TEXT NOT NULL, branch_id INTEGER NOT NULL, drug_id INTEGER NOT NULL,
    book_balance REAL NOT NULL, counted REAL NOT NULL, diff REAL NOT NULL, user_id INTEGER, note TEXT);

  CREATE TABLE IF NOT EXISTS ph_stock_levels(
    drug_id INTEGER NOT NULL REFERENCES drugs(id), branch_id INTEGER NOT NULL REFERENCES branches(id),
    min_qty REAL NOT NULL DEFAULT 0, reorder_qty REAL NOT NULL DEFAULT 0, PRIMARY KEY(drug_id, branch_id));

  -- Nhập kho (đã ghi sổ ngay khi lập; sai sót đính chính bằng phiếu điều chỉnh)
  CREATE TABLE IF NOT EXISTS ph_receipts(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, branch_id INTEGER NOT NULL, supplier_id INTEGER NOT NULL REFERENCES ph_suppliers(id),
    po_id INTEGER, invoice_no TEXT, received_at TEXT NOT NULL, due_date TEXT, total INTEGER NOT NULL DEFAULT 0,
    note TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS ph_receipt_items(
    id INTEGER PRIMARY KEY, receipt_id INTEGER NOT NULL REFERENCES ph_receipts(id), drug_id INTEGER NOT NULL REFERENCES drugs(id),
    batch_id INTEGER NOT NULL, batch_no TEXT NOT NULL, mfg_date TEXT, expiry_date TEXT NOT NULL,
    qty REAL NOT NULL, unit_cost REAL NOT NULL, discount INTEGER DEFAULT 0, vat REAL DEFAULT 0, line_total INTEGER NOT NULL);

  CREATE TABLE IF NOT EXISTS ph_adjustments(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, at TEXT NOT NULL, branch_id INTEGER NOT NULL, batch_id INTEGER NOT NULL,
    drug_id INTEGER NOT NULL, qty_delta REAL NOT NULL, reason TEXT NOT NULL, user_id INTEGER);

  -- Yêu cầu điều chỉnh tồn (T-14): mọi điều chỉnh giảm, tăng vượt ngưỡng hoặc thuốc KSĐB phải được người khác (quản lý) duyệt. Khi duyệt mới ghi ph_adjustments + trừ/cộng tồn.
  CREATE TABLE IF NOT EXISTS ph_adjustment_requests(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, at TEXT NOT NULL, branch_id INTEGER NOT NULL, batch_id INTEGER NOT NULL, drug_id INTEGER NOT NULL,
    qty_delta REAL NOT NULL, value INTEGER DEFAULT 0, reason TEXT NOT NULL, controlled INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
    created_by INTEGER NOT NULL, decided_by INTEGER, decided_at TEXT, decision_note TEXT, adjustment_id INTEGER);

  CREATE TABLE IF NOT EXISTS ph_transfers(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, from_branch_id INTEGER NOT NULL, to_branch_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'in_transit',   -- in_transit | received | discrepancy | resolved
    sent_by INTEGER, sent_at TEXT, received_by INTEGER, received_at TEXT, note TEXT, resolution TEXT);
  CREATE TABLE IF NOT EXISTS ph_transfer_items(
    id INTEGER PRIMARY KEY, transfer_id INTEGER NOT NULL REFERENCES ph_transfers(id), drug_id INTEGER NOT NULL,
    batch_id INTEGER NOT NULL, batch_no TEXT NOT NULL, expiry_date TEXT NOT NULL, mfg_date TEXT, unit_cost REAL NOT NULL,
    qty REAL NOT NULL, received_qty REAL);

  CREATE TABLE IF NOT EXISTS ph_stocktakes(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, branch_id INTEGER NOT NULL, kind TEXT DEFAULT 'periodic',  -- periodic | adhoc | blind
    status TEXT NOT NULL DEFAULT 'open', started_at TEXT, created_by INTEGER, approved_by INTEGER, approved_at TEXT, note TEXT);
  CREATE TABLE IF NOT EXISTS ph_stocktake_items(
    id INTEGER PRIMARY KEY, stocktake_id INTEGER NOT NULL REFERENCES ph_stocktakes(id), batch_id INTEGER NOT NULL, drug_id INTEGER NOT NULL,
    system_qty REAL NOT NULL, counted_qty REAL, diff REAL, reason TEXT);

  CREATE TABLE IF NOT EXISTS ph_destructions(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, branch_id INTEGER NOT NULL, reason TEXT NOT NULL, method TEXT,
    council TEXT, witness TEXT, total_value INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', -- pending | approved
    has_controlled INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, approved_by INTEGER, approved_at TEXT);
  CREATE TABLE IF NOT EXISTS ph_destruction_items(
    id INTEGER PRIMARY KEY, destruction_id INTEGER NOT NULL REFERENCES ph_destructions(id), batch_id INTEGER NOT NULL,
    drug_id INTEGER NOT NULL, qty REAL NOT NULL, value INTEGER DEFAULT 0);

  CREATE TABLE IF NOT EXISTS ph_dispenses(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, branch_id INTEGER NOT NULL, prescription_id INTEGER NOT NULL REFERENCES prescriptions(id),
    patient_id INTEGER NOT NULL, at TEXT NOT NULL, dispensed_by INTEGER NOT NULL, second_user_id INTEGER,
    recipient_name TEXT, recipient_doc TEXT, recipient_address TEXT, total INTEGER DEFAULT 0, note TEXT);
  CREATE TABLE IF NOT EXISTS ph_dispense_items(
    id INTEGER PRIMARY KEY, dispense_id INTEGER NOT NULL REFERENCES ph_dispenses(id), rx_item_id INTEGER NOT NULL, drug_id INTEGER NOT NULL,
    batch_id INTEGER NOT NULL, batch_no TEXT, qty REAL NOT NULL, unit_price INTEGER DEFAULT 0, manual_reason TEXT);

  CREATE TABLE IF NOT EXISTS ph_po(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, supplier_id INTEGER NOT NULL REFERENCES ph_suppliers(id), branch_id INTEGER NOT NULL,
    ordered_at TEXT, expected_at TEXT, total INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'draft', -- draft|pending|approved|sent|partial|done|cancelled
    created_by INTEGER, approved_by INTEGER, exception_by INTEGER, note TEXT);
  CREATE TABLE IF NOT EXISTS ph_po_items(
    id INTEGER PRIMARY KEY, po_id INTEGER NOT NULL REFERENCES ph_po(id), drug_id INTEGER NOT NULL REFERENCES drugs(id),
    qty REAL NOT NULL, received_qty REAL NOT NULL DEFAULT 0, unit_price INTEGER NOT NULL DEFAULT 0);

  CREATE TABLE IF NOT EXISTS ph_payments(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, supplier_id INTEGER NOT NULL REFERENCES ph_suppliers(id),
    paid_at TEXT NOT NULL, method TEXT, amount INTEGER NOT NULL, note TEXT, created_by INTEGER);
  CREATE TABLE IF NOT EXISTS ph_payment_alloc(
    id INTEGER PRIMARY KEY, payment_id INTEGER NOT NULL REFERENCES ph_payments(id), receipt_id INTEGER NOT NULL REFERENCES ph_receipts(id), amount INTEGER NOT NULL);

  CREATE TABLE IF NOT EXISTS ph_partners(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, types TEXT NOT NULL,   -- insurance,lab,hospital,other
    tax_code TEXT, address TEXT, contact TEXT, phone TEXT, email TEXT, bank_account TEXT, notes TEXT, active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS ph_contracts(
    id INTEGER PRIMARY KEY, contract_no TEXT UNIQUE NOT NULL, partner_id INTEGER NOT NULL REFERENCES ph_partners(id), type TEXT,
    start_date TEXT NOT NULL, end_date TEXT NOT NULL, scope TEXT DEFAULT '', payment_terms TEXT, commission_pct REAL DEFAULT 0,
    attachment TEXT, version INTEGER DEFAULT 1, terminated INTEGER DEFAULT 0, terminated_reason TEXT, updated_by INTEGER);
  CREATE TABLE IF NOT EXISTS ph_contract_versions(
    id INTEGER PRIMARY KEY, contract_id INTEGER NOT NULL REFERENCES ph_contracts(id), version INTEGER NOT NULL,
    snapshot TEXT NOT NULL, changed_by INTEGER, changed_at TEXT DEFAULT CURRENT_TIMESTAMP);

  -- KT-01/02/03: thông tin mở rộng của thuốc/vật tư (bảng drugs là bảng chung, không thêm cột).
  CREATE TABLE IF NOT EXISTS ph_drug_ext(
    drug_id INTEGER PRIMARY KEY REFERENCES drugs(id), kind TEXT NOT NULL DEFAULT 'drug',   -- drug | supply
    supply_scope TEXT NOT NULL DEFAULT 'sale',                                             -- sale (bán cho bệnh nhân) | internal (dùng nội bộ)
    manufacturer TEXT, country TEXT, barcode TEXT, storage TEXT, group_name TEXT, default_supplier_id INTEGER,
    vat REAL DEFAULT 0, requires_expiry INTEGER DEFAULT 1);
  CREATE INDEX IF NOT EXISTS ix_ph_drug_ext_barcode ON ph_drug_ext(barcode);
  CREATE INDEX IF NOT EXISTS ix_drugs_ingredient ON drugs(active_ingredient);
  CREATE TABLE IF NOT EXISTS ph_drug_units(
    id INTEGER PRIMARY KEY, drug_id INTEGER NOT NULL REFERENCES drugs(id), unit TEXT NOT NULL, factor INTEGER NOT NULL CHECK(factor > 0),
    barcode TEXT, UNIQUE(drug_id, unit));

  -- KT-04: lịch sử giá bán; giá có hiệu lực tương lai được áp vào drugs.sale_price khi đến ngày.
  CREATE TABLE IF NOT EXISTS ph_price_history(
    id INTEGER PRIMARY KEY, drug_id INTEGER NOT NULL REFERENCES drugs(id), old_price INTEGER, new_price INTEGER NOT NULL,
    effective_from TEXT NOT NULL, applied INTEGER NOT NULL DEFAULT 0, reason TEXT, below_cost INTEGER DEFAULT 0,
    changed_by INTEGER, changed_at TEXT DEFAULT CURRENT_TIMESTAMP);

  -- KT-02: định mức vật tư theo dịch vụ, tự trừ kho khi dịch vụ hoàn thành (đồng bộ idempotent theo visit_services.id).
  CREATE TABLE IF NOT EXISTS ph_service_norms(
    id INTEGER PRIMARY KEY, service_id INTEGER NOT NULL REFERENCES services(id), drug_id INTEGER NOT NULL REFERENCES drugs(id),
    qty REAL NOT NULL CHECK(qty > 0), UNIQUE(service_id, drug_id));
  CREATE TABLE IF NOT EXISTS ph_norm_consumed(
    visit_service_id INTEGER PRIMARY KEY, at TEXT NOT NULL, branch_id INTEGER, shortage TEXT);

  -- KT-18: bảng giá theo nhà cung cấp (lịch sử, chỉ thêm).
  CREATE TABLE IF NOT EXISTS ph_supplier_prices(
    id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES ph_suppliers(id), drug_id INTEGER NOT NULL REFERENCES drugs(id),
    price INTEGER NOT NULL, effective_at TEXT NOT NULL, changed_by INTEGER, changed_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_ph_sp ON ph_supplier_prices(supplier_id, drug_id, id);

  -- KT-19: phiên bản điều chỉnh đơn đã gửi.
  CREATE TABLE IF NOT EXISTS ph_po_revisions(
    id INTEGER PRIMARY KEY, po_id INTEGER NOT NULL REFERENCES ph_po(id), revision INTEGER NOT NULL, snapshot TEXT NOT NULL,
    reason TEXT NOT NULL, changed_by INTEGER, changed_at TEXT DEFAULT CURRENT_TIMESTAMP);

  -- KT-09: bán lẻ tại quầy.
  CREATE TABLE IF NOT EXISTS ph_sales(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, branch_id INTEGER NOT NULL, at TEXT NOT NULL, customer_name TEXT,
    prescription_id INTEGER, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
    discount_reason TEXT, approved_by INTEGER, payment_method TEXT, created_by INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS ph_sale_items(
    id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES ph_sales(id), drug_id INTEGER NOT NULL, batch_id INTEGER NOT NULL,
    batch_no TEXT, qty REAL NOT NULL, unit_price INTEGER NOT NULL, line_total INTEGER NOT NULL);

  -- KT-10: trả thuốc về kho (tham chiếu phiếu phát hoặc hóa đơn bán lẻ gốc).
  CREATE TABLE IF NOT EXISTS ph_returns(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, branch_id INTEGER NOT NULL, at TEXT NOT NULL, dispense_id INTEGER, sale_id INTEGER,
    reason TEXT NOT NULL, refund INTEGER DEFAULT 0, created_by INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS ph_return_items(
    id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES ph_returns(id), dispense_item_id INTEGER, sale_item_id INTEGER,
    drug_id INTEGER NOT NULL, batch_id INTEGER NOT NULL, qty REAL NOT NULL, disposition TEXT NOT NULL,   -- restock | pending_destroy
    unit_price INTEGER DEFAULT 0, destroyed INTEGER DEFAULT 0);

  -- KT-20/21: trả hàng nhà cung cấp (giảm công nợ sau khi duyệt).
  CREATE TABLE IF NOT EXISTS ph_supplier_returns(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, receipt_id INTEGER NOT NULL REFERENCES ph_receipts(id), supplier_id INTEGER NOT NULL,
    branch_id INTEGER NOT NULL, at TEXT NOT NULL, reason TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',            -- pending | approved | rejected
    supplier_status TEXT NOT NULL DEFAULT 'waiting',   -- waiting (chờ NCC xác nhận) | exchanged | refunded
    created_by INTEGER NOT NULL, approved_by INTEGER, approved_at TEXT);
  CREATE TABLE IF NOT EXISTS ph_supplier_return_items(
    id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES ph_supplier_returns(id), receipt_item_id INTEGER, batch_id INTEGER NOT NULL,
    drug_id INTEGER NOT NULL, qty REAL NOT NULL, unit_cost REAL NOT NULL, line_total INTEGER NOT NULL);

  -- KT-12/13: thông báo tới người phụ trách (dược sĩ/quản lý của chi nhánh).
  CREATE TABLE IF NOT EXISTS ph_notifications(
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, branch_id INTEGER NOT NULL, user_id INTEGER NOT NULL, kind TEXT NOT NULL,
    message TEXT NOT NULL, ref TEXT, read INTEGER NOT NULL DEFAULT 0, UNIQUE(user_id, kind, ref));
  `);
  for (const t of IMMUTABLE) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${t} is append-only'); END;
             CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${t} is append-only'); END;`);
  }
}

module.exports = { migrate, IMMUTABLE };
