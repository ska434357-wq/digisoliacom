# DIGISOLIA CLOUD — Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Strict Multi-Tenant Isolation**: Every merchant resource (`products`, `sales`, `customers`, `suppliers`, `registers`, `stock_movements`, `members`, `audit_logs`) lives under `/tenants/{tenantId}/...` and carries `tenantId` matching the parent document ID. Cross-tenant reads or writes are unconditionally denied.
2. **Master Gate Membership**: Access to any subcollection of `/tenants/{tenantId}` requires an active membership record at `/tenants/{tenantId}/members/{request.auth.uid}` with `status == 'active'` and parent tenant `status != 'suspended'` (for operational writes).
3. **No Self-Assigned Privileges**:
   - Users cannot write to `/admins/{uid}` unless already a verified `isPlatformAdmin()`.
   - Users cannot escalate their `role` or change `status` on their own `/tenants/{tenantId}/members/{uid}` document.
   - Users cannot join an existing tenant without being added by an existing active `admin` of that tenant or by a `platformAdmin`.
4. **Immutable Financial Ledgers**: `sales`, `stock_movements`, `audit_logs`, and `payment_transactions` are append-only (`update` and `delete` are forbidden for tenant users).
5. **Server Timestamp Integrity**: All `createdAt` and `updatedAt` fields must match `request.time` on creation/update, and `createdAt` is immutable on update.
6. **Audited Super Admin Support Access**: DIGISOLIA Super Admin (`isPlatformAdmin()`) manages tenants, plans, support tickets, and platform payments, while detailed tenant sales/products/customers remain scoped unless explicitly opened via an audited `support_tickets` flow or tenant membership.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Cross-Tenant Sale Read**: User A (`commerce_001` admin) requests `GET /tenants/commerce_002/sales/sale_1` -> `PERMISSION_DENIED`.
2. **Role Self-Escalation**: Cashier in `commerce_001` updates `/tenants/commerce_001/members/{selfUid}` with `{ role: 'admin' }` -> `PERMISSION_DENIED`.
3. **Bootstrap Hijack**: Attacker sends `CREATE /tenants/commerce_001/members/{attackerUid}` with `{ role: 'admin' }` on an existing tenant -> `PERMISSION_DENIED`.
4. **Suspended Member Write**: Suspended cashier (`status: 'suspended'`) attempts `CREATE /tenants/commerce_001/sales/s1` -> `PERMISSION_DENIED`.
5. **Suspended Tenant POS Sale**: Active cashier in a `suspended` tenant attempts `CREATE /tenants/commerce_001/sales/s1` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: Tenant admin sends `CREATE /tenants/commerce_001/products/p1` with extra ghost field `{ isVerified: true }` -> `PERMISSION_DENIED`.
7. **Sale Mutation / Fraudulent Refund**: Cashier attempts `UPDATE /tenants/commerce_001/sales/s1` with `{ totalXof: 0 }` -> `PERMISSION_DENIED`.
8. **Timestamp Spoofing**: User sends `CREATE /tenants/commerce_001/sales/s1` with backdated `createdAt: "2020-01-01T00:00:00Z"` -> `PERMISSION_DENIED`.
9. **ID Poisoning**: User sends `CREATE /tenants/commerce_001/products/../../other` or a 500-char document ID -> `PERMISSION_DENIED`.
10. **Unverified Email Spoofing**: Request with `email == 'ska434357@gmail.com'` and `email_verified == false` -> `PERMISSION_DENIED`.
11. **Cashier Creating Product**: User with `role == 'cashier'` attempts `CREATE /tenants/commerce_001/products/p1` -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: Signed-in user attempts `LIST /users` or `LIST /support_tickets` without owner/admin scope -> `PERMISSION_DENIED`.
