-- Up Migration

INSERT INTO permissions (code, description)
VALUES ('order.trace', 'Truy vết đầy đủ đơn hàng trên máy phụ trách (FR-AUD-11)')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.brand_id IS NULL
  AND r.code IN ('PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF')
  AND p.code = 'order.trace'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Down Migration

DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'order.trace');
DELETE FROM permissions WHERE code = 'order.trace';
