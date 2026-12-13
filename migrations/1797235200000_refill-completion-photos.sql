-- Up Migration
ALTER TABLE refill_sessions ADD COLUMN completion_photo_urls jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE refill_sessions ADD CONSTRAINT ck_refill_completion_photos CHECK (
  jsonb_typeof(completion_photo_urls) = 'array' AND jsonb_array_length(completion_photo_urls) <= 3
);
COMMENT ON COLUMN refill_sessions.completion_photo_urls IS 'Ảnh nhân viên chụp khi hoàn tất nạp (ADR-0056), tách khỏi camera giám sát.';

-- Down Migration
ALTER TABLE refill_sessions DROP COLUMN completion_photo_urls;
