// Bảng đợt 2 của module pharmacy: đối tác mua thuốc (B2B), đơn thuốc giao tận nơi, hàng hoàn, bảo hiểm, xét nghiệm gửi ngoài,
// chuyển tuyến, hoa hồng. Chứng từ tiền/kho là append-only (trigger).
const IMMUTABLE = ['ph_b2b_alloc', 'ph_b2b_payments', 'ph_delivery_returns', 'ph_delivery_return_items'];

function migrate(db) {
  // Cột mới của ph_partners (hồ sơ đối tác mua thuốc)
  for (const [col, ddl] of [['license_no', 'TEXT'], ['license_expiry', 'TEXT'], ['group_id', 'INTEGER'], ['credit_limit', 'INTEGER DEFAULT 0'],
    ['payment_days', 'INTEGER DEFAULT 30'], ['branch_id', 'INTEGER'],
    ['facility_type', 'TEXT'], ['license_address', 'TEXT'], ['license_copy_ref', 'TEXT']])
    if (!db.hasColumn('ph_partners', col)) db.exec(`ALTER TABLE ph_partners ADD COLUMN ${col} ${ddl}`);

  if (!db.hasColumn('deliveries', 'courier_note')) db.exec('ALTER TABLE deliveries ADD COLUMN courier_note TEXT');   // ghi chú cho người giao (cùng cột với module delivery)

  db.exec(`
  -- Kho bán buôn: một chi nhánh/điểm tồn riêng (branches) gắn giấy chứng nhận đủ điều kiện kinh doanh dược phạm vi bán buôn + GDP. Đơn đối tác chỉ xuất từ đây.
  CREATE TABLE IF NOT EXISTS ph_warehouses(
    id INTEGER PRIMARY KEY, branch_id INTEGER NOT NULL UNIQUE REFERENCES branches(id), type TEXT NOT NULL DEFAULT 'wholesale', address TEXT NOT NULL,
    license_no TEXT NOT NULL, license_scope TEXT NOT NULL, license_expiry TEXT NOT NULL, gdp_no TEXT, gdp_expiry TEXT,
    responsible_name TEXT, responsible_license TEXT, active INTEGER NOT NULL DEFAULT 1, updated_by INTEGER, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS ph_b2b_config(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS ph_price_groups(
    id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, default_discount_pct REAL NOT NULL DEFAULT 0, active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS ph_price_group_items(
    id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES ph_price_groups(id), drug_id INTEGER NOT NULL REFERENCES drugs(id),
    price INTEGER NOT NULL, UNIQUE(group_id, drug_id));
  -- Chiết khấu theo số lượng: group_id/drug_id NULL = áp cho mọi nhóm/mọi thuốc. Lấy mức cao nhất thỏa điều kiện.
  CREATE TABLE IF NOT EXISTS ph_volume_discounts(
    id INTEGER PRIMARY KEY, group_id INTEGER, drug_id INTEGER, min_qty REAL NOT NULL, discount_pct REAL NOT NULL);

  CREATE TABLE IF NOT EXISTS ph_b2b_orders(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, partner_id INTEGER NOT NULL REFERENCES ph_partners(id), branch_id INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pending',    -- pending | approved | packed | returned | cancelled | rejected
    payment_method TEXT NOT NULL DEFAULT 'credit',   -- credit (ghi nợ) | cod (thu hộ khi giao)
    subtotal INTEGER NOT NULL DEFAULT 0, discount INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, cod_amount INTEGER DEFAULT 0,
    note TEXT, recipient_name TEXT, recipient_phone TEXT, address TEXT,
    created_at TEXT NOT NULL, created_by INTEGER, approved_by INTEGER, approved_at TEXT, reject_reason TEXT, cancel_reason TEXT,
    packed_by INTEGER, packed_at TEXT, seal_code TEXT, delivery_id INTEGER, due_date TEXT,
    invoice_status TEXT NOT NULL DEFAULT 'none',     -- none | pending (chờ xuất hóa đơn) | issued | adjust_needed (hàng hoàn sau khi đã xuất)
    invoice_no TEXT, invoice_error TEXT, returned_at TEXT,
    -- Bản chụp giấy phép tại thời điểm bán (lưu theo luật, không đổi khi hồ sơ đối tác đổi)
    buyer_facility_type TEXT, buyer_license_no TEXT, buyer_license_expiry TEXT, buyer_license_address TEXT, buyer_license_copy TEXT,
    seller_warehouse_id INTEGER, seller_license_no TEXT, seller_license_expiry TEXT, seller_gdp_no TEXT);
  CREATE INDEX IF NOT EXISTS ix_ph_b2b_orders_partner ON ph_b2b_orders(partner_id, status);
  CREATE TABLE IF NOT EXISTS ph_b2b_order_items(
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES ph_b2b_orders(id), drug_id INTEGER NOT NULL REFERENCES drugs(id),
    qty REAL NOT NULL, list_price INTEGER NOT NULL, unit_price INTEGER NOT NULL, discount_pct REAL NOT NULL DEFAULT 0, line_total INTEGER NOT NULL);
  -- Lô đã xuất cho đơn (FEFO). Dùng để hoàn về đúng lô.
  CREATE TABLE IF NOT EXISTS ph_b2b_alloc(
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, order_item_id INTEGER NOT NULL, drug_id INTEGER NOT NULL, batch_id INTEGER NOT NULL,
    batch_no TEXT, expiry_date TEXT, qty REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS ph_b2b_cart(
    id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL, drug_id INTEGER NOT NULL REFERENCES drugs(id), qty REAL NOT NULL, UNIQUE(partner_id, drug_id));
  CREATE TABLE IF NOT EXISTS ph_b2b_payments(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, partner_id INTEGER NOT NULL REFERENCES ph_partners(id), amount INTEGER NOT NULL CHECK(amount > 0),
    method TEXT, paid_at TEXT NOT NULL, note TEXT, created_by INTEGER);

  -- Đơn thuốc giao tận nơi: dược sĩ đóng gói (đã phát thuốc theo FEFO) và tạo dòng deliveries.
  CREATE TABLE IF NOT EXISTS ph_rx_packs(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, prescription_id INTEGER NOT NULL, dispense_id INTEGER NOT NULL, delivery_id INTEGER NOT NULL,
    branch_id INTEGER NOT NULL, seal_code TEXT NOT NULL, packed_by INTEGER NOT NULL, packed_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'packed');   -- packed | returned
  -- Hàng hoàn nhận về kho
  CREATE TABLE IF NOT EXISTS ph_delivery_returns(
    id INTEGER PRIMARY KEY, delivery_id INTEGER NOT NULL UNIQUE, source_type TEXT NOT NULL, source_id INTEGER, branch_id INTEGER NOT NULL,
    at TEXT NOT NULL, received_by INTEGER NOT NULL, note TEXT);
  CREATE TABLE IF NOT EXISTS ph_delivery_return_items(
    id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES ph_delivery_returns(id), drug_id INTEGER NOT NULL, batch_id INTEGER NOT NULL,
    qty REAL NOT NULL, disposition TEXT NOT NULL,   -- restock | pending_destroy
    condition TEXT, destroyed INTEGER NOT NULL DEFAULT 0);

  -- KT-24: bảo hiểm
  CREATE TABLE IF NOT EXISTS ph_ins_plans(
    id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL REFERENCES ph_partners(id), name TEXT NOT NULL,
    insurer_pct REAL NOT NULL, limit_amount INTEGER NOT NULL DEFAULT 0,   -- 0 = không giới hạn; hạn mức theo hợp đồng bảo hiểm của bệnh nhân
    coverage TEXT NOT NULL DEFAULT '{}', exclusions TEXT, active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS ph_ins_policies(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), plan_id INTEGER NOT NULL REFERENCES ph_ins_plans(id),
    policy_no TEXT NOT NULL UNIQUE, valid_from TEXT NOT NULL, valid_to TEXT NOT NULL, active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS ph_ins_claims(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, partner_id INTEGER NOT NULL REFERENCES ph_partners(id), period_from TEXT NOT NULL, period_to TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',     -- draft | sent | approved | rejected | paid
    total_requested INTEGER NOT NULL DEFAULT 0, total_approved INTEGER, reject_reason TEXT, resubmitted_to INTEGER, resubmit_of INTEGER,
    created_by INTEGER, created_at TEXT, sent_at TEXT, decided_at TEXT, paid_at TEXT, paid_amount INTEGER);
  CREATE TABLE IF NOT EXISTS ph_ins_lines(
    id INTEGER PRIMARY KEY, visit_id INTEGER NOT NULL, patient_id INTEGER NOT NULL, policy_id INTEGER NOT NULL REFERENCES ph_ins_policies(id),
    plan_id INTEGER NOT NULL, partner_id INTEGER NOT NULL, branch_id INTEGER NOT NULL DEFAULT 1, visit_date TEXT NOT NULL,
    total INTEGER NOT NULL, insurer_amount INTEGER NOT NULL, patient_amount INTEGER NOT NULL, detail TEXT NOT NULL,
    claim_id INTEGER, created_by INTEGER, created_at TEXT, voided INTEGER NOT NULL DEFAULT 0);

  CREATE UNIQUE INDEX IF NOT EXISTS ux_ph_ins_lines_visit ON ph_ins_lines(visit_id) WHERE voided = 0;

  -- KT-25: xét nghiệm gửi ngoài
  CREATE TABLE IF NOT EXISTS ph_lab_tests(
    id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL REFERENCES ph_partners(id), code TEXT NOT NULL, name TEXT NOT NULL,
    cost_price INTEGER NOT NULL DEFAULT 0, sale_price INTEGER NOT NULL DEFAULT 0, turnaround_hours INTEGER NOT NULL DEFAULT 48, active INTEGER DEFAULT 1,
    UNIQUE(partner_id, code));
  CREATE TABLE IF NOT EXISTS ph_lab_orders(
    id INTEGER PRIMARY KEY, sample_code TEXT UNIQUE NOT NULL, patient_id INTEGER NOT NULL REFERENCES patients(id), visit_id INTEGER, partner_id INTEGER NOT NULL REFERENCES ph_partners(id),
    branch_id INTEGER NOT NULL DEFAULT 1, doctor_id INTEGER, collected_by INTEGER NOT NULL, collected_at TEXT NOT NULL, sample_condition TEXT,
    status TEXT NOT NULL DEFAULT 'collected',   -- collected | sent | resulted | cancelled
    sent_at TEXT, due_at TEXT, result_text TEXT, result_file TEXT, result_file_name TEXT, result_at TEXT, resulted_by INTEGER,
    cost_total INTEGER NOT NULL DEFAULT 0, price_total INTEGER NOT NULL DEFAULT 0, consent_at TEXT NOT NULL, cancel_reason TEXT);
  CREATE TABLE IF NOT EXISTS ph_lab_order_items(
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES ph_lab_orders(id), test_id INTEGER NOT NULL, name TEXT NOT NULL, cost_price INTEGER NOT NULL, sale_price INTEGER NOT NULL);

  -- KT-26: chuyển tuyến
  CREATE TABLE IF NOT EXISTS ph_referrals(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, patient_id INTEGER NOT NULL REFERENCES patients(id), visit_id INTEGER, partner_id INTEGER NOT NULL REFERENCES ph_partners(id),
    branch_id INTEGER NOT NULL DEFAULT 1, diagnosis TEXT NOT NULL, reason TEXT NOT NULL, summary TEXT, medications TEXT, tests TEXT,
    referred_at TEXT NOT NULL, doctor_id INTEGER, consent_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',   -- active | cancelled
    feedback TEXT, feedback_at TEXT, feedback_by INTEGER, cancel_reason TEXT, created_by INTEGER);

  -- KT-27: hoa hồng
  CREATE TABLE IF NOT EXISTS ph_comm_rules(
    id INTEGER PRIMARY KEY, contract_id INTEGER NOT NULL REFERENCES ph_contracts(id), service_type TEXT NOT NULL DEFAULT '*',   -- lab | referral | insurance | *
    kind TEXT NOT NULL, value REAL NOT NULL DEFAULT 0, tiers TEXT,     -- percent | fixed | tiered
    direction TEXT NOT NULL DEFAULT 'pay',                              -- pay (phòng khám trả đối tác) | receive (đối tác trả phòng khám)
    valid_from TEXT, valid_to TEXT, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT);
  CREATE TABLE IF NOT EXISTS ph_comm_statements(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, partner_id INTEGER NOT NULL REFERENCES ph_partners(id), period_from TEXT NOT NULL, period_to TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',   -- draft | confirmed | paid
    total_pay INTEGER NOT NULL DEFAULT 0, total_receive INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL DEFAULT 0,
    partner_ack TEXT, partner_ack_at TEXT, created_by INTEGER, created_at TEXT, confirmed_by INTEGER, confirmed_at TEXT, paid_at TEXT, pay_method TEXT, pay_ref TEXT);
  CREATE TABLE IF NOT EXISTS ph_comm_lines(
    id INTEGER PRIMARY KEY, statement_id INTEGER NOT NULL REFERENCES ph_comm_statements(id), source_type TEXT NOT NULL, source_id INTEGER NOT NULL,
    txn_date TEXT NOT NULL, service_type TEXT NOT NULL, base_amount INTEGER NOT NULL DEFAULT 0, contract_id INTEGER, rule_id INTEGER,
    direction TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT, UNIQUE(source_type, source_id));
  -- Điều chỉnh sang kỳ sau (kỳ đã chốt không sửa): được đưa vào bảng đối soát kế tiếp.
  CREATE TABLE IF NOT EXISTS ph_comm_adjust(
    id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL REFERENCES ph_partners(id), amount INTEGER NOT NULL, direction TEXT NOT NULL DEFAULT 'pay',
    reason TEXT NOT NULL, ref_statement_id INTEGER, created_by INTEGER, created_at TEXT, statement_id INTEGER);
  `);
  for (const t of IMMUTABLE) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${t} is append-only'); END;
             CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${t} is append-only'); END;`);
  }
  // delivery_return_items: chỉ cột destroyed được đổi (đánh dấu đã hủy hàng hoàn không nhập lại được)
  db.exec(`DROP TRIGGER IF EXISTS ph_delivery_return_items_no_update;
    CREATE TRIGGER ph_delivery_return_items_no_update BEFORE UPDATE ON ph_delivery_return_items
      WHEN NEW.qty <> OLD.qty OR NEW.batch_id <> OLD.batch_id OR NEW.disposition <> OLD.disposition OR NEW.return_id <> OLD.return_id OR NEW.destroyed < OLD.destroyed
      BEGIN SELECT RAISE(ABORT, 'ph_delivery_return_items is append-only'); END;`);
  // Bảng đối soát hoa hồng đã chốt không sửa: dòng chỉ xóa được khi bảng còn nháp; bảng đã chốt chỉ đổi sang "đã thanh toán".
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS ph_comm_lines_no_update BEFORE UPDATE ON ph_comm_lines BEGIN SELECT RAISE(ABORT, 'ph_comm_lines is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS ph_comm_lines_no_delete BEFORE DELETE ON ph_comm_lines
      WHEN (SELECT status FROM ph_comm_statements WHERE id = OLD.statement_id) <> 'draft' BEGIN SELECT RAISE(ABORT, 'statement closed'); END;
    CREATE TRIGGER IF NOT EXISTS ph_comm_stmt_no_delete BEFORE DELETE ON ph_comm_statements WHEN OLD.status <> 'draft' BEGIN SELECT RAISE(ABORT, 'statement closed'); END;
    CREATE TRIGGER IF NOT EXISTS ph_comm_stmt_closed BEFORE UPDATE ON ph_comm_statements
      WHEN OLD.status <> 'draft' AND NOT (OLD.status = 'confirmed' AND NEW.status = 'paid' AND NEW.total_pay = OLD.total_pay AND NEW.total_receive = OLD.total_receive
        AND NEW.net = OLD.net AND NEW.period_from = OLD.period_from AND NEW.period_to = OLD.period_to)
      BEGIN SELECT RAISE(ABORT, 'statement closed'); END;`);
}

module.exports = { migrate, IMMUTABLE };
