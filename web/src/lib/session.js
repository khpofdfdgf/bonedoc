// Thông tin phiên đăng nhập cho các trang: const { user, hasRole, can, tenant, scope, go } = useSession();
//   user: { id, username, full_name, roles[], perms[], kind (owner/staff/partner), partner_type, partner_role, branch_id, region_id, regions[], owner }
//   roles: { mã vai trò: tên hiển thị }   menu/items: menu được phép (items có thêm icon, groupLabel)
//   tenant: { code, name, status, plan_code, plan_name, features[], limits } (null khi chạy một phòng khám)
//   scope: { owner, home_region, regions[], admin_regions[], shared: { patients[], records[], pharmacy[], staff[], reports[] } }
//   partnerTypes: { buyer: 'Đối tác mua thuốc', ... }
//   hasRole('doctor')  can('clinical.break_glass')  hasFeature('crm')  go('patients', { id: 5 })  reload() = tải lại /api/me
import { createContext, useContext } from 'react';

export const SessionContext = createContext(null);

export function useSession() {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession() chỉ dùng bên trong khung đã đăng nhập');
  return s;
}

export function makeSession(me, extra = {}) {
  const user = me.user;
  const roles = new Set(user.roles || []);
  const perms = new Set(user.perms || []);
  const features = new Set(me.tenant ? me.tenant.features || [] : null);
  return {
    user,
    roles: me.roles || {},
    menu: me.menu || [],
    tenant: me.tenant || null,
    scope: me.scope || null,
    partnerTypes: me.partner_types || {},
    // Vị trí trong đối tác theo loại: { imaging: { staff: { label }, doctor: { label, license: true } } }; user.partner_role = vị trí hiệu lực
    partnerRoles: me.partner_roles || {},
    hasRole: (r) => roles.has(r),   // admin KHÔNG tự có quyền chuyên môn
    can: (p) => perms.has(p),
    hasFeature: (f) => !me.tenant || features.has(f),
    ...extra,
  };
}
