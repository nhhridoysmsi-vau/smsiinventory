# Security Specification — SMSI INVENTORY PRO

## 1. Core Data Invariants
1. **Unapproved Users Locked Out**: No user with `status != 'approved'` may read or write any company inventory, master data, reports, balances, transactions, or audit records.
2. **No Self-Assigned Privilege**: Only the verified bootstrapped Super Admin (`nhhridoysmsi@gmail.com`, `email_verified == true`) or an existing approved `super_admin` can assign `admin` or `super_admin` roles or approve accounts.
3. **Immutable Audit Trail**: Documents inside `/auditLogs` cannot be updated or deleted by any client user, including Super Admins.
4. **Idempotent & Validated Transactions**: Every inventory transaction uses a deterministic `isValidId()` document ID and exact server timestamps (`createdAt == request.time`).
5. **Non-Negative Usable Stock**: Rules block updates to `/stockBalances` that result in negative `usableScaled` balances via normal client operations.
6. **PII Isolation**: User profile documents (`/users/{userId}`) containing email and mobile numbers are strictly readable only by the document owner or approved `admin`/`super_admin` roles.
7. **Controlled Corrections**: Posted transactions cannot be deleted; only `admin`/`super_admin` may mark a transaction as `reversed` when linked to a reversing entry.

## 2. Adversarial Test Matrix ("Dirty Dozen")
1. Unauthenticated read on `/items` → `PERMISSION_DENIED`
2. Pending user (`status: 'pending'`) list query on `/transactions` → `PERMISSION_DENIED`
3. Spoofed Super Admin email with `email_verified: false` → `PERMISSION_DENIED`
4. Newly registered user creating `/users/{uid}` with `role: 'super_admin'` → `PERMISSION_DENIED`
5. Approved `staff` updating own `/users/{uid}` to set `role: 'admin'` → `PERMISSION_DENIED`
6. Non-admin reading another user's `/users/{otherUid}` PII → `PERMISSION_DENIED`
7. Shadow field injection (`extraAdminFlag: true`) on `/items/{itemId}` create → `PERMISSION_DENIED`
8. Negative `usableScaled: -50000` write on `/stockBalances/{id}` → `PERMISSION_DENIED`
9. Client-forged `createdAt` timestamp on `/transactions/{txId}` → `PERMISSION_DENIED`
10. Super Admin attempting to delete `/auditLogs/{logId}` → `PERMISSION_DENIED`
11. `viewer` attempting to create `/transactions/{txId}` → `PERMISSION_DENIED`
12. Path ID poisoning with 500-char ID or invalid characters (`../bad$id`) → `PERMISSION_DENIED`
