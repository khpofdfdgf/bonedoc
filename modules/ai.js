'use strict';
// Trợ lý AI trong phần mềm phòng khám: nhân viên mọi vai trò hỏi đáp, tra dữ liệu trong quyền, thêm tri thức, thao tác qua công cụ MCP.
// Dữ liệu bệnh nhân chỉ lấy theo vai trò + phạm vi khu vực; không gửi họ tên/SĐT/ngày sinh cho nhà cung cấp AI.
const L = require('../platform/modules/ai/lib');
const R = require('../platform/modules/ai/rag');
const P = require('../platform/modules/ai');
const crypto = require('node:crypto');

const STAFF_ANY = '*';
const DOCTOR_CHAT_ROLES = ['doctor', 'nurse', 'receptionist', 'manager', 'admin', 'owner'];
const OPEN_PAGES = new Set(['home', 'patients', 'register', 'appointments', 'queue', 'clin_records', 'clin_orders', 'clin_lab', 'ph_drugs', 'ph_stock', 'fin_billing', 'hr_portal', 'ai']);
const PATIENT_ROLES = new Set(['doctor', 'nurse', 'receptionist', 'manager', 'admin', 'owner']);

// AI có quyền như con người, trừ mục tài khoản
// Quyền thực tế được kiểm tra qua permission system của từng phòng khám
const AI_FULL_ACCESS_ROLES = ['owner', 'admin', 'manager', 'doctor', 'nurse', 'pharmacist', 'accountant', 'hr', 'technician', 'receptionist'];
const AI_NO_ACCOUNT_ACCESS = ['user_accounts', 'password_change', 'user_permissions']; // AI không truy cập mục tài khoản

const TOOL_DEFS = {
  knowledge_search: { description: 'Tìm tri thức y khoa dùng chung và tri thức của phòng khám.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  clinic_info: { description: 'Thông tin phòng khám: chi nhánh, bác sĩ, dịch vụ.', parameters: { type: 'object', properties: {} } },
  drug_lookup: { description: 'Tra thuốc theo tên hoặc hoạt chất.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  patient_lookup: { description: 'Tìm bệnh nhân trong phạm vi được phép. Chỉ trả dữ liệu cần thiết, đã ẩn danh.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  my_work: { description: 'Việc hôm nay của tôi: lịch, hàng chờ, chỉ định, đơn thuốc.', parameters: { type: 'object', properties: {} } },
  web_search: { description: 'Tìm tri thức y khoa công khai trên internet. Không đưa dữ liệu bệnh nhân vào truy vấn.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  web_fetch: { description: 'Đọc một trang web công khai để trích dẫn.', parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
  add_knowledge: { description: 'Đề nghị thêm tri thức vào RAG. Phải xác nhận trước khi lưu.', parameters: { type: 'object', properties: { scope: { type: 'string', enum: ['global', 'clinic'] }, category: { type: 'string', enum: ['medical', 'admin', 'revenue', 'hr', 'other'] }, audience: { type: 'string', enum: ['staff', 'patient', 'all'] }, title: { type: 'string' }, body: { type: 'string' }, source_url: { type: 'string' }, source_name: { type: 'string' } }, required: ['scope', 'category', 'title', 'body'] } },
  open_page: { description: 'Mở một trang trong phần mềm cho người dùng.', parameters: { type: 'object', properties: { page: { type: 'string' } }, required: ['page'] } },
  create_clinical_note: { description: 'Tạo ghi chú lâm sàng mới cho bệnh nhân. Phải xác nhận trước khi lưu.', parameters: { type: 'object', properties: { patient_ref: { type: 'number' }, chief_complaint: { type: 'string' }, history: { type: 'string' }, examination: { type: 'string' }, assessment: { type: 'string' }, plan: { type: 'string' } }, required: ['patient_ref', 'chief_complaint'] } },
  update_clinical_note: { description: 'Chỉnh sửa ghi chú lâm sàng đã có. Chỉ cho ghi chú của mình hoặc của phòng khám.', parameters: { type: 'object', properties: { note_ref: { type: 'number' }, chief_complaint: { type: 'string' }, history: { type: 'string' }, examination: { type: 'string' }, assessment: { type: 'string' }, plan: { type: 'string' } }, required: ['note_ref'] } },
  create_prescription: { description: 'Kê đơn thuốc cho bệnh nhân. Phải xác nhận trước khi lưu.', parameters: { type: 'object', properties: { patient_ref: { type: 'number' }, diagnosis_icd: { type: 'string' }, diagnosis_text: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { drug_ref: { type: 'number' }, dose: { type: 'string' }, frequency: { type: 'string' }, days: { type: 'number', minimum: 1, maximum: 90 }, instructions: { type: 'string' } }, required: ['drug_ref', 'dose'] } } }, required: ['patient_ref', 'diagnosis_text'] } },
  update_prescription: { description: 'Chỉnh sửa đơn thuốc đã có. Chỉ cho đơn thuốc của mình.', parameters: { type: 'object', properties: { prescription_ref: { type: 'number' }, diagnosis_icd: { type: 'string' }, diagnosis_text: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { drug_ref: { type: 'number' }, dose: { type: 'string' }, frequency: { type: 'string' }, days: { type: 'number', minimum: 1, maximum: 90 }, instructions: { type: 'string' } }, required: ['drug_ref', 'dose'] } } }, required: ['prescription_ref'] } },
};
const TOOL_ROLE = {
  knowledge_search: null, clinic_info: null, drug_lookup: null, web_search: null, web_fetch: null, open_page: null,
  my_work: ['doctor', 'nurse', 'technician', 'pharmacist', 'receptionist', 'manager', 'owner', 'admin'],
  patient_lookup: ['doctor', 'nurse', 'receptionist', 'manager', 'admin', 'owner'],
  add_knowledge: ['owner', 'admin', 'manager', 'doctor', 'pharmacist', 'accountant', 'hr'],
  create_clinical_note: ['doctor', 'nurse'],
  update_clinical_note: ['doctor', 'nurse'],
  create_prescription: ['doctor', 'pharmacist'],
  update_prescription: ['doctor', 'pharmacist'],
};

module.exports = {
  name: 'ai',
  toolDefs: TOOL_DEFS,
  menu: [
    { key: 'ai', label: 'Trợ lý AI', roles: STAFF_ANY, icon: 'message', group: 'ai', order: 1 },
    { key: 'doctor_chat', label: 'Tin nhắn bác sĩ', roles: DOCTOR_CHAT_ROLES, icon: 'message', group: 'ai', order: 2 },
  ],
  routes(r, ctx) {
    const { db, fail } = ctx;
    const svc = () => ctx.platform?.services?.ai || fail(503, 'Dịch vụ AI chưa sẵn sàng');
    const rolesOf = (q) => q.user.roles || [];
    const hasRole = (q, list) => !list || list.some((x) => rolesOf(q).includes(x));
    // Dịch vụ AI nằm ở nền tảng; lỗi của nó có status nhưng không phải HttpError của phòng khám.
    // Đổi sang lỗi của phòng khám để trả đúng mã thay vì 500.
    const aiCall = async (fn) => {
      try { return await fn(); } catch (e) { if (e?.status >= 400 && e?.status < 600) fail(e.status, e.message); throw e; }
    };
    const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const safeWebQuery = (raw) => {
      let q = L.redactQuery(raw);
      const names = db.all('SELECT full_name FROM patients LIMIT 2000').map((x) => x.full_name).filter((n) => n && n.length >= 4);
      for (const n of names) if (q.toLowerCase().includes(n.toLowerCase())) q = q.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '[bệnh nhân]');
      return q;
    };
    const safeWebUrl = (raw) => {
      const u = L.publicUrl(raw);
      if (!u) return raw;   // web.fetch sẽ báo lỗi địa chỉ
      if (L.hasDirectId(u.search)) fail(400, 'Không gửi dữ liệu nhận diện bệnh nhân lên internet');
      const names = db.all('SELECT full_name FROM patients LIMIT 2000').map((x) => x.full_name).filter((n) => n && n.length >= 4);
      const href = u.href.toLowerCase();
      if (names.some((n) => href.includes(n.toLowerCase()))) fail(400, 'Không gửi dữ liệu nhận diện bệnh nhân lên internet');
      return u.href;
    };
    const age = (dob) => {
      const m = /^(\d{4})/.exec(String(dob || ''));
      if (!m) return null;
      const y = Number(m[1]);
      return y > 1900 && y <= new Date().getFullYear() ? new Date().getFullYear() - y : null;
    };

    function toolsFor(q) {
      return Object.entries(TOOL_DEFS).filter(([name]) => hasRole(q, TOOL_ROLE[name])).map(([name, t]) => ({ name, ...t }));
    }

    function patientLookup(q, query) {
      if (!hasRole(q, TOOL_ROLE.patient_lookup)) fail(403, 'Bạn không có quyền tra cứu bệnh nhân');
      const sc = q.scope.sql('p.branch_id', 'patients');
      const like = '%' + String(query || '').trim().slice(0, 80) + '%';
      const rows = db.all(`SELECT p.id, p.code, p.full_name, p.dob, p.gender, p.branch_id, p.allergy, p.medical_history FROM patients p
        WHERE p.deleted_at IS NULL AND (p.full_name LIKE ? OR p.code LIKE ?) AND ${sc.sql} ORDER BY p.id DESC LIMIT 5`, like, like, ...sc.params);
      const clinical = rolesOf(q).includes('doctor') || rolesOf(q).includes('nurse');
      const items = rows.map((p) => {
        const out = { ref: p.id, code: p.code, age: age(p.dob), gender: p.gender, branch_id: p.branch_id };
        if (clinical) {
          out.allergy = p.allergy || null;
          out.medical_history = p.medical_history || null;
          out.recent_visits = db.all(`SELECT v.id, v.registered_at, v.status, e.diagnosis_text, e.diagnosis_icd FROM visits v
            LEFT JOIN clinical_encounters e ON e.visit_id = v.id WHERE v.patient_id = ? ORDER BY v.id DESC LIMIT 3`, p.id);
          out.medications = db.all(`SELECT d.name, d.active_ingredient, i.dose, i.frequency, i.days FROM prescription_items i
            JOIN prescriptions pr ON pr.id = i.prescription_id JOIN drugs d ON d.id = i.drug_id
            WHERE pr.patient_id = ? AND pr.status <> 'cancelled' ORDER BY pr.id DESC LIMIT 10`, p.id);
        }
        return out;
      });
      return { count: items.length, patients: items, note: 'Dữ liệu đã bỏ họ tên, số điện thoại, CCCD và ngày sinh. Mở hồ sơ để xem chi tiết.' };
    }

    function myWork(q) {
      const roles = rolesOf(q), today = localDate();
      const out = { date: today };
      if (roles.includes('doctor')) out.visits = db.all(`SELECT v.id, v.queue_no, v.status, v.reason, p.id AS patient_ref FROM visits v JOIN patients p ON p.id = v.patient_id
        WHERE v.doctor_id = ? AND substr(v.registered_at,1,10) = ? ORDER BY v.queue_no LIMIT 30`, q.user.id, today);
      if (roles.includes('nurse')) out.visits = db.all(`SELECT v.id, v.queue_no, v.status, v.reason, p.id AS patient_ref FROM visits v JOIN patients p ON p.id = v.patient_id
        WHERE substr(v.registered_at,1,10) = ? ORDER BY v.queue_no LIMIT 30`, today);
      if (roles.includes('technician')) out.orders = db.all(`SELECT s.id, s.status, sv.name AS service, p.id AS patient_ref FROM visit_services s
        JOIN services sv ON sv.id = s.service_id JOIN visits v ON v.id = s.visit_id JOIN patients p ON p.id = v.patient_id
        WHERE s.status IN ('ordered','doing') ORDER BY s.id DESC LIMIT 30`);
      if (roles.includes('pharmacist')) out.prescriptions = db.all(`SELECT pr.id, pr.code, pr.status, p.id AS patient_ref FROM prescriptions pr JOIN patients p ON p.id = pr.patient_id
        WHERE pr.status IN ('issued','partially_dispensed') ORDER BY pr.id DESC LIMIT 30`);
      if (roles.includes('receptionist')) out.appointments = db.all(`SELECT a.code, a.start_at, a.status FROM appointments a
        WHERE substr(a.start_at,1,10) = ? ORDER BY a.start_at LIMIT 30`, today);
      if (roles.includes('manager')) out.summary = { visits: db.get('SELECT COUNT(*) n FROM visits WHERE substr(registered_at,1,10) = ?', today).n,
        appointments: db.get('SELECT COUNT(*) n FROM appointments WHERE substr(start_at,1,10) = ?', today).n };
      return out;
    }

    function executor(q) {
      return async (name, args) => {
        // KIỂM TRA PERMISSION AI - AI có quyền như con người, trừ mục tài khoản
        try {
          const perm = require('./ai-permissions.js').checkAiPermission(q, name,
            name.includes('create_') || name.includes('update_') || name === 'add_knowledge' ? 'write' : 'read', ctx);

          if (!perm.allowed) {
            fail(403, `Bạn không có quyền sử dụng công cụ AI "${name}"`);
          }
        } catch (permError) {
          fail(403, permError.message);
        }

        const ai = svc();
        if (name === 'knowledge_search') {
          const hits = ai.rag.search({ tenant: ctx.tenant?.code, realm: 'staff', roles: rolesOf(q), query: String(args.query || '').slice(0, 500), limit: 8 });
          return { hits: hits.map((h) => ({ title: h.title, category: h.category, scope: h.scope, text: h.text, source: h.source_url || h.source_name || 'RAG' })),
            sources: hits.map((h) => ({ title: h.title, url: h.source_url, kind: h.scope === 'global' ? 'rag' : 'clinic' })) };
        }
        if (name === 'web_search') {
          const r = await ai.web.search(safeWebQuery(args.query));
          return { ...r, sources: r.results.map((x) => ({ title: x.title, url: x.url, kind: 'web' })) };
        }
        if (name === 'web_fetch') {
          const r = await ai.web.fetch(safeWebUrl(String(args.url || '')));
          return { ...r, sources: [{ title: r.url, url: r.url, kind: 'web' }] };
        }
        if (name === 'clinic_info') {
          return { clinic: { code: ctx.tenant?.code, name: ctx.tenant?.name },
            branches: db.all('SELECT id, name, address, phone FROM branches WHERE active = 1 LIMIT 20'),
            doctors: db.all("SELECT id, full_name FROM users WHERE active = 1 AND (',' || roles || ',') LIKE '%,doctor,%' LIMIT 50"),
            services: db.all('SELECT code, name, category, price FROM services WHERE active = 1 LIMIT 60') };
        }
        if (name === 'drug_lookup') {
          const like = '%' + String(args.query || '').trim().slice(0, 80) + '%';
          return { drugs: db.all(`SELECT code, name, active_ingredient, strength, dosage_form, route, unit, control_class, sale_price FROM drugs
            WHERE active = 1 AND (name LIKE ? OR active_ingredient LIKE ? OR code LIKE ?) LIMIT 20`, like, like, like) };
        }
        if (name === 'patient_lookup') { if (!svc().settings().patient_context) fail(403, 'Quản trị đã tắt việc AI đọc dữ liệu bệnh nhân.'); return patientLookup(q, args.query); }
        if (name === 'my_work') { if (!svc().settings().patient_context) fail(403, 'Quản trị đã tắt việc AI đọc dữ liệu bệnh nhân.'); return myWork(q); }
        if (name === 'add_knowledge') {
          const scope = args.scope === 'global' ? 'global' : 'clinic';
          const category = R.CATEGORIES[args.category] ? args.category : 'medical';
          if (!svc().canContribute(rolesOf(q), scope, category)) fail(403, 'Bạn không có quyền thêm tri thức này');
          const summary = `${scope === 'global' ? 'Tri thức y khoa dùng chung' : 'Tri thức riêng phòng khám'}: ${L.oneLine(args.title, 120)}`;
          const p = svc().createPending({ realm: 'staff', tenant: ctx.tenant?.code, ownerId: q.user.id, action: 'add_knowledge', args: { scope, category, audience: args.audience, title: args.title, body: args.body, source_url: args.source_url, source_name: args.source_name }, summary });
          return { requires_confirmation: p };
        }
        if (name === 'create_clinical_note') {
          const patient_ref = Number(args.patient_ref);
          if (!svc().settings().clinical_write) fail(403, 'Quản trị đã tắt việc AI viết hồ sơ lâm sàng.');
          const patient = db.get('SELECT id FROM patients WHERE id = ? AND deleted_at IS NULL', patient_ref);
          if (!patient) fail(404, 'Không tìm thấy bệnh nhân');

          // Sử dụng AI Agent thay vì createPending trực tiếp
          const aiAgent = require('./ai-agent.js');
          const actionData = aiAgent.createAiAgentAction(ctx, { q, name, args, type: 'create' });

          // Thêm old_data nếu có
          const existingNote = db.get('SELECT * FROM clinical_notes WHERE patient_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1', patient_ref);
          if (existingNote) {
            actionData.old_data = {
              chief_complaint: existingNote.chief_complaint,
              history: existingNote.history,
              examination: existingNote.examination,
              assessment: existingNote.assessment,
              plan: existingNote.plan
            };
          }

          const pending = svc().createPending({
            realm: 'staff',
            tenant: ctx.tenant?.code,
            ownerId: q.user.id,
            action: 'ai_agent_action',
            args: actionData,
            summary: actionData.description
          });

          return { requires_confirmation: pending };
        }
        if (name === 'update_clinical_note') {
          const note_ref = Number(args.note_ref);
          if (!svc().settings().clinical_write) fail(403, 'Quản trị đã tắt việc AI sửa hồ sơ lâm sàng.');

          const note = db.get('SELECT id, patient_id, created_by FROM clinical_notes WHERE id = ? AND deleted_at IS NULL', note_ref);
          if (!note) fail(404, 'Không tìm thấy ghi chú');
          if (note.created_by !== q.user.username && !hasRole(q, ['owner', 'admin', 'manager'])) fail(403, 'Chỉ người tạo hoặc quản lý được sửa');

          const summary = `Chỉnh sửa ghi chú lâm sàng ${note_ref}`;
          const p = svc().createPending({ realm: 'staff', tenant: ctx.tenant?.code, ownerId: q.user.id, action: 'update_clinical_note', args: { note_ref, chief_complaint: args.chief_complaint, history: args.history, examination: args.examination, assessment: args.assessment, plan: args.plan }, summary });
          return { requires_confirmation: p };
        }
        if (name === 'create_prescription') {
          const patient_ref = Number(args.patient_ref);
          if (!svc().settings().clinical_write) fail(403, 'Quản trị đã tắt việc AI kê đơn.');
          const patient = db.get('SELECT id FROM patients WHERE id = ? AND deleted_at IS NULL', patient_ref);
          if (!patient) fail(404, 'Không tìm thấy bệnh nhân');

          const summary = `Kê đơn thuốc cho bệnh nhân ${patient_ref}: ${args.diagnosis_text}`;
          const p = svc().createPending({ realm: 'staff', tenant: ctx.tenant?.code, ownerId: q.user.id, action: 'create_prescription', args: { patient_ref, diagnosis_icd: args.diagnosis_icd, diagnosis_text: args.diagnosis_text, items: args.items }, summary });
          return { requires_confirmation: p };
        }
        if (name === 'update_prescription') {
          const prescription_ref = Number(args.prescription_ref);
          if (!svc().settings().clinical_write) fail(403, 'Quản trị đã tắt việc AI sửa đơn thuốc.');

          const pres = db.get('SELECT id, patient_id, created_by FROM prescriptions WHERE id = ? AND status <> ?', prescription_ref, 'cancelled');
          if (!pres) fail(404, 'Không tìm thấy đơn thuốc');
          if (pres.created_by !== q.user.username && !hasRole(q, ['owner', 'admin', 'manager'])) fail(403, 'Chỉ người tạo hoặc quản lý được sửa');

          const summary = `Chỉnh sửa đơn thuốc ${prescription_ref}`;
          const p = svc().createPending({ realm: 'staff', tenant: ctx.tenant?.code, ownerId: q.user.id, action: 'update_prescription', args: { prescription_ref, diagnosis_icd: args.diagnosis_icd, diagnosis_text: args.diagnosis_text, items: args.items }, summary });
          return { requires_confirmation: p };
        }
        if (name === 'open_page') {
          const page = String(args.page || '');
          if (!OPEN_PAGES.has(page)) fail(400, 'Trang không hợp lệ');
          return { client_action: { type: 'navigate', page } };
        }
        fail(400, 'Công cụ không có');
      };
    }

    function systemFor(q, language, message) {
      const skill = svc().skills?.promptFor?.({ tenant: ctx.tenant?.code, message }) || '';
      return P.withLanguage(`${svc().settings().system_prompt}\n\nNgười dùng là nhân viên phòng khám ${ctx.tenant?.name || ''} (${ctx.tenant?.code || ''}), vai trò: ${rolesOf(q).join(', ')}. Chỉ trả dữ liệu trong quyền. Không nêu họ tên, SĐT, CCCD hay ngày sinh của bệnh nhân trong câu trả lời.${skill}`, language);
    }

    r.get('/api/ai/status', STAFF_ANY, () => ({ live: svc().providers.live(), providers: svc().providers.status(), internet: svc().settings().internet_enabled }));
    r.get('/api/ai/conversations', STAFF_ANY, (q) => ({ items: svc().conversations('staff', ctx.tenant?.code, q.user.id) }));
    r.get('/api/ai/conversations/:id', STAFF_ANY, async (q) => {
      const c = await aiCall(() => svc().conversationOwned(q.params.id, { realm: 'staff', tenant: ctx.tenant?.code, ownerId: q.user.id }));
      return { conversation: { id: c.id, title: c.title, language: c.language }, messages: svc().history(c.id, 100) };
    });
    r.post('/api/ai/chat', STAFF_ANY, async (q) => {
      const message = L.oneLine(q.body?.message, 4000);
      if (message.length < 2) fail(400, 'Nhập câu hỏi');
      let convId, language;
      if (q.body?.conversation_id) {
        const c = await aiCall(() => svc().conversationOwned(q.body.conversation_id, { realm: 'staff', tenant: ctx.tenant?.code, ownerId: q.user.id }));
        convId = c.id;
        language = q.body?.language !== undefined ? svc().setConversationLanguage(convId, q.body.language) : P.normLanguage(c.language);
      } else {
        language = P.normLanguage(q.body?.language);
        convId = svc().newConversation({ realm: 'staff', tenant: ctx.tenant?.code, ownerId: q.user.id, title: message, language });
      }
      const msgs = svc().history(convId, 20).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
      msgs.push({ role: 'user', content: message });
      const out = await aiCall(() => svc().runChat({ realm: 'staff', tenant: ctx.tenant?.code, userKey: 's:' + q.user.id, system: systemFor(q, language, message), messages: msgs, tools: toolsFor(q), executeTool: executor(q), maxTurns: 5 }));
      svc().addMessage(convId, 'user', message);
      svc().addMessage(convId, 'assistant', out.text, { sources: out.sources, provider: out.provider, model: out.model });
      return { conversation_id: convId, language, ...out };
    });
    // ---------- Tin nhắn bác sĩ - bệnh nhân ----------
    const doctorAll = (q) => hasRole(q, ['owner', 'admin', 'manager']);
    r.get('/api/ai/doctor/conversations', STAFF_ANY, async (q) => aiCall(() =>
      svc().doctorChat.staffConversations(ctx.tenant?.code, q.user, { all: doctorAll(q) })));
    r.get('/api/ai/doctor/conversations/:id', STAFF_ANY, async (q) => aiCall(() =>
      svc().doctorChat.staffConversation(ctx.tenant?.code, q.user, { all: doctorAll(q) }, q.params.id)));
    r.post('/api/ai/doctor/conversations/:id/messages', STAFF_ANY, async (q) => {
      const out = await aiCall(() => svc().doctorChat.staffSend(ctx.tenant?.code, q.user, { all: doctorAll(q) }, q.params.id, q.body?.body));
      q.audit('create', 'doctor_message', out.message.id, { conversation_id: q.params.id });
      return out;
    });
    r.post('/api/ai/doctor/conversations/:id/read', STAFF_ANY, async (q) => aiCall(() =>
      svc().doctorChat.staffRead(ctx.tenant?.code, q.user, { all: doctorAll(q) }, q.params.id)));
    r.post('/api/ai/doctor/conversations/:id/status', STAFF_ANY, async (q) => aiCall(() =>
      svc().doctorChat.staffStatus(ctx.tenant?.code, q.user, { all: doctorAll(q) }, q.params.id, q.body?.status)));
    // Helper functions for AI Agent
    function getAiMode(q) {
      const setting = db.get(`
        SELECT value FROM user_settings
        WHERE user_id = ? AND key = 'ai.mode'
      `, q.user.id);

      if (setting) return setting.value;

      // Default: ASK_IMPORTANT
      db.insert('user_settings', {
        user_id: q.user.id,
        key: 'ai.mode',
        value: 'ask_important',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });

      return 'ask_important';
    }

    function createAiAgentPendingAction(q, actionData) {
      const aiAgent = require('./ai-agent.js');
      const mode = getAiMode(q);

      const pending = {
        tenant_code: ctx.tenant?.code,
        user_id: q.user.id,
        username: q.user.username,
        user_roles: JSON.stringify(q.user.roles || []),
        mode,
        type: actionData.type,
        tool: actionData.tool,
        target_type: actionData.target_type,
        target_id: actionData.target_id,
        old_data: actionData.old_data ? JSON.stringify(actionData.old_data) : null,
        new_data: JSON.stringify(actionData.new_data),
        description: actionData.description,
        risk_level: actionData.risk_level,
        status: 'pending_approval',
        needs_approval: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      return db.insert('ai_pending_actions', pending);
    }

    function executeAiAgentAction(q, actionData) {
      // Simple execution logic - trong thực tế cần phức tạp hơn
      const { type, target_type, new_data } = actionData;

      if (target_type === 'clinical_note' && type === 'create') {
        const note = {
          patient_id: new_data.patient_ref,
          branch_id: q.scope.defaultBranchId,
          chief_complaint: new_data.chief_complaint || '',
          history: new_data.history || '',
          examination: new_data.examination || '',
          assessment: new_data.assessment || '',
          plan: new_data.plan || '',
          created_by: q.user.username,
          created_by_user_id: q.user.id
        };

        const id = db.insert('clinical_notes', note);
        q.audit('ai_agent_auto', 'clinical_note', id, {
          tool: actionData.tool,
          mode: getAiMode(q)
        });

        return { ok: true, id, ...note };
      }

      return { ok: false, error: 'Không hỗ trợ loại action này' };
    }
    r.post('/api/ai/confirm', STAFF_ANY, async (q) => {
      const p = await aiCall(() => svc().takePending(q.body?.id, { realm: 'staff', tenant: ctx.tenant?.code, ownerId: q.user.id }));
      if (p.action === 'add_knowledge') {
        const a = p.args;
        if (!svc().canContribute(rolesOf(q), a.scope, a.category)) fail(403, 'Bạn không còn quyền thêm tri thức này');
        const doc = await aiCall(() => svc().addKnowledge({ ...a, tenant_code: ctx.tenant?.code, created_by: q.user.username }));
        q.audit('create', 'ai_knowledge', doc.id, { title: doc.title, scope: doc.scope, category: doc.category });
        return { ok: true, document: doc };
      } else if (p.action === 'create_clinical_note') {
        const a = p.args;
        if (!hasRole(q, ['doctor', 'nurse'])) fail(403, 'Bạn không có quyền tạo ghi chú lâm sàng');

        const note = {
          patient_id: a.patient_ref,
          branch_id: q.scope.defaultBranchId,
          chief_complaint: a.chief_complaint || '',
          history: a.history || '',
          examination: a.examination || '',
          assessment: a.assessment || '',
          plan: a.plan || '',
          created_by: q.user.username,
          created_by_user_id: q.user.id
        };

        const id = db.insert('clinical_notes', note);
        q.audit('create', 'clinical_note', id, { patient_id: a.patient_ref });
        return { ok: true, note: { id, ...note } };
      } else if (p.action === 'update_clinical_note') {
        const a = p.args;
        const note = db.get('SELECT id FROM clinical_notes WHERE id = ? AND deleted_at IS NULL', a.note_ref);
        if (!note) fail(404, 'Không tìm thấy ghi chú');

        const updates = {};
        if (a.chief_complaint !== undefined) updates.chief_complaint = a.chief_complaint;
        if (a.history !== undefined) updates.history = a.history;
        if (a.examination !== undefined) updates.examination = a.examination;
        if (a.assessment !== undefined) updates.assessment = a.assessment;
        if (a.plan !== undefined) updates.plan = a.plan;

        db.update('clinical_notes', { id: a.note_ref }, updates);
        q.audit('update', 'clinical_note', a.note_ref, { updates: Object.keys(updates) });
        return { ok: true };
      } else if (p.action === 'create_prescription') {
        const a = p.args;
        if (!hasRole(q, ['doctor', 'pharmacist'])) fail(403, 'Bạn không có quyền kê đơn');

        const pres = {
          patient_id: a.patient_ref,
          branch_id: q.scope.defaultBranchId,
          diagnosis_icd: a.diagnosis_icd || '',
          diagnosis_text: a.diagnosis_text || '',
          status: 'draft',
          created_by: q.user.username,
          created_by_user_id: q.user.id
        };

        const presId = db.insert('prescriptions', pres);

        if (a.items && Array.isArray(a.items)) {
          for (const item of a.items) {
            db.insert('prescription_items', {
              prescription_id: presId,
              drug_id: item.drug_ref,
              dose: item.dose,
              frequency: item.frequency || '',
              days: item.days || 0,
              instructions: item.instructions || ''
            });
          }
        }

        q.audit('create', 'prescription', presId, { patient_id: a.patient_ref });
        return { ok: true, prescription: { id: presId, ...pres } };
      } else if (p.action === 'update_prescription') {
        const a = p.args;
        const pres = db.get('SELECT id FROM prescriptions WHERE id = ? AND status <> ?', a.prescription_ref, 'cancelled');
        if (!pres) fail(404, 'Không tìm thấy đơn thuốc');

        const updates = {};
        if (a.diagnosis_icd !== undefined) updates.diagnosis_icd = a.diagnosis_icd;
        if (a.diagnosis_text !== undefined) updates.diagnosis_text = a.diagnosis_text;

        db.update('prescriptions', { id: a.prescription_ref }, updates);

        q.audit('update', 'prescription', a.prescription_ref, { updates: Object.keys(updates) });
        return { ok: true };
      } else {
        fail(400, 'Việc này không hỗ trợ');
      }
    });
    const bodyMark = (body) => ({
      length: String(body || '').length,
      sha256: crypto.createHash('sha256').update(String(body || '')).digest('hex').slice(0, 16),
    });
    const knowledgeChanges = (before, after, updates) => {
      const changes = {};
      if (updates.title !== undefined) changes.title = { from: before.title, to: after.title };
      if (updates.body !== undefined) changes.body = { from: bodyMark(before.body), to: bodyMark(after.body) };
      for (const k of ['category', 'audience', 'source_url', 'source_name']) {
        if (updates[k] !== undefined) changes[k] = { from: before[k] ?? null, to: after[k] ?? null };
      }
      return changes;
    };
    const findKnowledge = (q, id) => svc().rag.list({ realm: 'staff', roles: rolesOf(q), tenant: ctx.tenant?.code }).find((d) => d.id === Number(id));
    r.get('/api/ai/knowledge', STAFF_ANY, (q) => ({ items: svc().rag.list({ realm: 'staff', roles: rolesOf(q), tenant: ctx.tenant?.code, scope: q.query.scope || null, category: q.query.category || null }).map((d) => ({ ...stripBody(d), can_manage: svc().canManageKnowledge(rolesOf(q), q.user.username, d) })) }));
    r.get('/api/ai/knowledge/:id', STAFF_ANY, (q) => {
      const doc = findKnowledge(q, q.params.id);
      if (!doc) fail(404, 'Không thấy tài liệu');
      return doc; // bản đầy đủ cho màn sửa; list vẫn chỉ có preview
    });
    r.post('/api/ai/knowledge', STAFF_ANY, async (q) => {
      const b = q.body || {};
      const scope = b.scope === 'global' ? 'global' : 'clinic';
      const category = R.CATEGORIES[b.category] ? b.category : 'medical';
      if (!svc().canContribute(rolesOf(q), scope, category)) fail(403, 'Bạn không có quyền thêm tri thức này');
      const doc = await aiCall(() => svc().addKnowledge({ ...b, scope, category, tenant_code: ctx.tenant?.code, created_by: q.user.username }));
      q.audit('create', 'ai_knowledge', doc.id, { title: doc.title, scope, category, version: doc.version || 1, body: bodyMark(doc.body) });
      return doc;
    });
    r.put('/api/ai/knowledge/:id', STAFF_ANY, async (q) => {
      const id = Number(q.params.id);
      const b = q.body || {};
      const doc = findKnowledge(q, id);
      if (!doc) fail(404, 'Không thấy tài liệu');
      if (!svc().canManageKnowledge(rolesOf(q), q.user.username, doc)) {
        fail(403, doc.scope === 'global' ? 'Chỉ chủ phòng khám hoặc quản trị được sửa tri thức toàn nền tảng' : 'Chỉ người thêm hoặc quản lý được sửa');
      }
      if (b.scope !== undefined && b.scope !== doc.scope) fail(400, 'Không đổi phạm vi tri thức khi sửa; hãy tạo bản sao.');

      const updates = {};
      if (b.title !== undefined) updates.title = String(b.title).slice(0, 200);
      if (b.body !== undefined) updates.body = String(b.body).slice(0, 200000);
      if (b.category !== undefined && R.CATEGORIES[b.category]) updates.category = b.category;
      if (b.audience !== undefined && ['staff', 'patient', 'all'].includes(b.audience)) updates.audience = b.audience;
      if (b.source_url !== undefined) updates.source_url = b.source_url ? String(b.source_url).slice(0, 500) : null;
      if (b.source_name !== undefined) updates.source_name = b.source_name ? String(b.source_name).slice(0, 120) : null;

      const updated = await aiCall(() => svc().rag.update(id, updates));
      q.audit('update', 'ai_knowledge', id, { version: updated.version, fields: Object.keys(updates), changes: knowledgeChanges(doc, updated, updates) });
      return updated;
    });
    r.del('/api/ai/knowledge/:id', STAFF_ANY, (q) => {
      const id = Number(q.params.id);
      const doc = findKnowledge(q, id);
      if (!doc) fail(404, 'Không thấy tài liệu');
      if (!svc().canManageKnowledge(rolesOf(q), q.user.username, doc)) {
        fail(403, doc.scope === 'global' ? 'Chỉ chủ phòng khám hoặc quản trị được xóa tri thức toàn nền tảng' : 'Chỉ người thêm hoặc quản lý được xóa');
      }
      svc().rag.remove(id);
      q.audit('delete', 'ai_knowledge', id, { title: doc.title, scope: doc.scope, version: doc.version || 1 });
      return { ok: true };
    });
  },
};

function stripBody(d) {
  return { id: d.id, scope: d.scope, tenant_code: d.tenant_code, category: d.category, audience: d.audience, title: d.title,
    source_url: d.source_url, source_name: d.source_name, created_by: d.created_by, created_at: d.created_at, updated_at: d.updated_at,
    version: d.version || 1, body_length: String(d.body || '').length, preview: String(d.body || '').slice(0, 240) };
}