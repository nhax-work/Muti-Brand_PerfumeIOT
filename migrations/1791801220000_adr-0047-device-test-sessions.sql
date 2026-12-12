-- Up Migration
ALTER TYPE machine_operating_mode ADD VALUE IF NOT EXISTS 'TEST';

CREATE TABLE device_test_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_id uuid NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    context_kind varchar(20) NOT NULL CHECK (context_kind IN ('MACHINE','REFILL','MAINTENANCE')),
    context_id uuid,
    status varchar(20) NOT NULL DEFAULT 'PREPARING' CHECK (status IN ('PREPARING','STARTING','ACTIVE','STOPPING','ENDED','FAILED')),
    previous_mode machine_operating_mode NOT NULL,
    previous_ticket_id uuid,
    reason varchar(255),
    lease_until timestamptz NOT NULL,
    next_sequence int NOT NULL DEFAULT 0 CHECK (next_sequence >= 0),
    capability_confirmed boolean NOT NULL DEFAULT false,
    last_keepalive_at timestamptz,
    last_keepalive_token varchar(100),
    last_keepalive_sequence int,
    last_device_at timestamptz,
    device_state jsonb,
    stop_requested_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((context_kind = 'MACHINE') = (context_id IS NULL))
);
CREATE UNIQUE INDEX uq_device_test_machine_active ON device_test_sessions(machine_id)
    WHERE status IN ('PREPARING','STARTING','ACTIVE','STOPPING');
CREATE INDEX idx_device_test_lease ON device_test_sessions(status, lease_until);

CREATE TABLE device_test_commands (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES device_test_sessions(id) ON DELETE CASCADE,
    command_token varchar(100) NOT NULL UNIQUE,
    action varchar(30) NOT NULL,
    wire_action varchar(64) NOT NULL,
    arguments jsonb NOT NULL DEFAULT '{}',
    sequence int,
    status varchar(20) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','ACCEPTED','REJECTED','EXPIRED','FAILED')),
    expires_at timestamptz,
    responded_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_device_test_commands_queue ON device_test_commands(session_id, status, created_at);

INSERT INTO permissions(code, description) VALUES ('machine.test','Thử thiết bị trong phiên TEST có giám sát') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code IN ('PLATFORM_SUPER_ADMIN','OPERATIONS_STAFF','INVENTORY_STAFF') AND p.code='machine.test'
ON CONFLICT DO NOTHING;

-- Down Migration
DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code='machine.test');
DELETE FROM permissions WHERE code='machine.test';
DROP TABLE device_test_commands;
DROP TABLE device_test_sessions;
-- Không tự mở bán khi hạ phiên bản có máy TEST; giữ máy ở bảo trì.
UPDATE machines SET operating_mode='MAINTENANCE' WHERE operating_mode::text='TEST';
UPDATE machine_status_histories SET from_operating_mode='MAINTENANCE' WHERE from_operating_mode::text='TEST';
UPDATE machine_status_histories SET to_operating_mode='MAINTENANCE' WHERE to_operating_mode::text='TEST';
ALTER TYPE machine_operating_mode RENAME TO machine_operating_mode_with_test;
CREATE TYPE machine_operating_mode AS ENUM ('NORMAL','DRAINING','MAINTENANCE','DISABLED');
ALTER TABLE machines DROP CONSTRAINT chk_machine_decommissioned_not_normal;
ALTER TABLE machines ALTER COLUMN operating_mode DROP DEFAULT;
ALTER TABLE machines ALTER COLUMN operating_mode TYPE machine_operating_mode USING operating_mode::text::machine_operating_mode;
ALTER TABLE machines ALTER COLUMN operating_mode SET DEFAULT 'NORMAL';
ALTER TABLE machines ADD CONSTRAINT chk_machine_decommissioned_not_normal CHECK (decommissioned_at IS NULL OR operating_mode <> 'NORMAL');
ALTER TABLE machine_status_histories ALTER COLUMN from_operating_mode TYPE machine_operating_mode USING from_operating_mode::text::machine_operating_mode;
ALTER TABLE machine_status_histories ALTER COLUMN to_operating_mode TYPE machine_operating_mode USING to_operating_mode::text::machine_operating_mode;
DROP TYPE machine_operating_mode_with_test;
