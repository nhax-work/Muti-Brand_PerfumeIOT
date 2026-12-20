#!/usr/bin/env bash
# Làm sạch CSDL staging và dựng sẵn dữ liệu cho buổi hội đồng. Chạy trên VM; từ laptop thì dùng
# scripts/reset-defense.ps1 (tự chép script này lên VM rồi chạy).
#
#   bash infra/staging/reset-defense.sh                  # hỏi xác nhận rồi làm sạch + dựng dữ liệu
#   bash infra/staging/reset-defense.sh --real-prices    # giữ giá của seed gốc thay vì giá demo 5.000đ
#   bash infra/staging/reset-defense.sh --check          # chỉ kiểm kịch bản, không đổi gì
#   bash infra/staging/reset-defense.sh --restore FILE   # quay lại một bản sao lưu
#
# XÓA TOÀN BỘ dữ liệu: tài khoản, thương hiệu, đơn hàng, thanh toán, phiếu khiếu nại. Trước khi xóa script
# luôn sao lưu ra ~/backup-before-defense-*.sql.gz và kiểm bản sao lưu đọc được; lỗi ở bước nào sau đó thì
# tự khôi phục bản sao lưu. Không đụng volume (ảnh, chứng chỉ HTTPS của Caddy) và cấu hình broker MQTT.
#
# BẬT MÁY M001 TRƯỚC KHI CHẠY: script chờ tín hiệu của máy để không sinh phiếu bảo trì "mất kết nối".
#
# Kịch bản dữ liệu: xem đầu file scripts/seed-defense.ts.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/scentstation/app}"
SECRETS_DIR="${SECRETS_DIR:-/opt/scentstation/secrets}"
BACKUP_DIR="${BACKUP_DIR:-$HOME}"
export SECRETS_DIR
export COMPOSE_PROGRESS=quiet

here="$(cd "$(dirname "$0")" && pwd)"
# File seed nằm cạnh script này khi chép từ laptop lên, không thì lấy trong repo. Luôn gắn vào container từ
# ngoài để chạy được cả khi image đang deploy chưa có file này.
seed_file="$here/seed-defense.ts"
[ -f "$seed_file" ] || seed_file="$here/../../scripts/seed-defense.ts"

mode=reset
assume_yes=false
restore_file=""
seed_args=()
while [ $# -gt 0 ]; do
  case "$1" in
    --check) mode=check ;;
    --restore)
      mode=restore
      restore_file="${2:?Thiếu đường dẫn bản sao lưu sau --restore}"
      shift
      ;;
    --real-prices) seed_args+=(--real-prices) ;;
    --yes) assume_yes=true ;;
    *)
      echo "Không hiểu tham số: $1" >&2
      exit 2
      ;;
  esac
  shift
done

# shellcheck disable=SC1091
. "$SECRETS_DIR/compose.env"

# </dev/null: docker compose run/exec đọc stdin, để nguyên thì nó nuốt phần còn lại của phiên SSH.
run() { bash "$APP_DIR/infra/staging/run.sh" "$@" < /dev/null; }
psql_stdin() {
  bash "$APP_DIR/infra/staging/run.sh" exec -T db \
    psql -q -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" "$@"
}
tool() {
  run run --rm --no-deps -T -w /app -e npm_config_update_notifier=false \
    -v "$seed_file:/app/scripts/seed-defense.ts:ro" api "$@"
}
step() { printf '\n==> %s\n' "$1"; }

confirm() {
  $assume_yes && return
  local answer=""
  echo "$1"
  read -r -p 'Gõ XOA STAGING để tiếp tục: ' answer < /dev/tty
  [ "$answer" = "XOA STAGING" ] || { echo "Đã dừng, chưa đổi gì."; exit 1; }
}

drop_schema() {
  echo "SET client_min_messages = warning; DROP SCHEMA public CASCADE;
        CREATE SCHEMA public AUTHORIZATION \"$DB_USER\";" | psql_stdin
}

backup() { # $1 = file đích
  run exec -T db pg_dump -U "$DB_USER" "$DB_NAME" | gzip > "$1"
  verify_backup "$1"
}

# Bản sao lưu phải giải nén được, có dòng kết thúc của pg_dump và có dữ liệu bảng users.
verify_backup() {
  gzip -t "$1" || return 1
  # Không dùng `zcat | grep -q`: grep thoát sớm làm zcat lỗi SIGPIPE và pipefail báo sai.
  [ "$(zcat "$1" | grep -c 'PostgreSQL database dump complete')" -ge 1 ] || return 1
  [ "$(zcat "$1" | grep -c '^COPY public\.users ')" -eq 1 ]
}

restore() { # $1 = bản sao lưu
  run stop api
  drop_schema
  # Schema public đã có sẵn sau drop_schema; bản dump có thể mang theo dòng tạo lại nó.
  zcat "$1" | sed '/^CREATE SCHEMA public;$/d' | psql_stdin -1 > /dev/null
  run up -d api
}

show_state() {
  echo "SELECT m.serial_number AS may, m.status, m.operating_mode AS che_do, m.last_seen_at AS tin_hieu_cuoi,
               count(s.id) AS so_slot, count(r.id) AS dang_thue
          FROM machines m JOIN machine_slots s ON s.machine_id = m.id
          LEFT JOIN slot_rentals r ON r.slot_id = s.id AND r.status IN ('ACTIVE', 'EXPIRING', 'GRACE')
         GROUP BY m.id ORDER BY 1;
        SELECT (SELECT count(*) FROM brands) AS thuong_hieu, (SELECT count(*) FROM users) AS tai_khoan,
               (SELECT count(*) FROM orders) AS don_hang,
               (SELECT count(*) FROM payments WHERE provider = 'payos' AND status = 'SUCCEEDED') AS payos_thanh_cong,
               (SELECT count(*) FROM refund_claims WHERE status = 'OPEN') AS khieu_nai_mo;" | psql_stdin
}

if pgrep -f 'staging/deploy\.sh' > /dev/null; then
  echo "Đang có một lần deploy chạy — đợi xong rồi chạy lại." >&2
  exit 1
fi

case "$mode" in
  check)
    show_state
    tool npx tsx scripts/seed-defense.ts --check
    exit
    ;;
  restore)
    verify_backup "$restore_file" || { echo "Bản sao lưu hỏng hoặc thiếu: $restore_file" >&2; exit 1; }
    # --yes là đường tự khôi phục khi làm sạch lỗi giữa chừng: CSDL lúc đó dở dang, không có gì để giữ.
    if ! $assume_yes; then
      show_state
      confirm "Dữ liệu hiện tại sẽ bị thay bằng $restore_file."
      safety="$BACKUP_DIR/backup-before-restore-$(date +%Y%m%d-%H%M%S).sql.gz"
      step "Sao lưu dữ liệu hiện tại: $safety"
      backup "$safety" || { echo "Sao lưu không đạt — dừng, chưa đổi gì." >&2; exit 1; }
    fi
    step "Khôi phục"
    restore "$restore_file"
    show_state
    exit
    ;;
esac

[ -f "$seed_file" ] || { echo "Không thấy seed-defense.ts cạnh script hoặc trong repo." >&2; exit 1; }
echo "Dữ liệu staging hiện tại:"
show_state
confirm "TOÀN BỘ dữ liệu trên sẽ bị xóa và thay bằng dữ liệu hội đồng. Mọi người phải đăng nhập lại."

# Rớt SSH giữa chừng thì script vẫn chạy tiếp tới cùng; xem lại kết quả trong file log.
trap '' HUP
log="$BACKUP_DIR/reset-defense-$(date +%Y%m%d-%H%M%S).log"
exec > >(tee -i "$log") 2>&1
echo "Log: $log"

# Hiệu chuẩn bơm của M001 là thông số đo trên máy thật, không phải dữ liệu demo: giữ lại qua lần làm sạch.
calibration="$(echo "SELECT format('UPDATE machine_slots s SET calibrated_dosage_ml = %L, actuator_run_ms = %L
    FROM machines m WHERE m.id = s.machine_id AND m.serial_number = %L AND s.slot_number = %s;',
    s.calibrated_dosage_ml, s.actuator_run_ms, m.serial_number, s.slot_number)
  FROM machine_slots s JOIN machines m ON m.id = s.machine_id
 WHERE m.serial_number = 'M001' ORDER BY s.slot_number;" | psql_stdin -At)"

step "Dừng API và sao lưu"
run stop api
file="$BACKUP_DIR/backup-before-defense-$(date +%Y%m%d-%H%M%S).sql.gz"
if ! backup "$file"; then
  echo "Sao lưu không đạt — bật lại API, chưa xóa gì." >&2
  run up -d api
  exit 1
fi
ls -lh "$file"

# Từ đây CSDL bị thay đổi: thoát vì bất kỳ lý do gì trước khi xong đều quay lại bản sao lưu vừa tạo.
# Dùng EXIT chứ không dùng ERR: ERR không bắt được lệnh lỗi bên trong hàm.
restore_on_exit() {
  trap - EXIT
  trap '' INT TERM
  printf '\n!! Lỗi giữa chừng — đang khôi phục %s\n' "$file"
  # Chạy tiến trình riêng: gọi hàm trong `if` làm bash bỏ qua `set -e` bên trong hàm đó.
  if bash "$0" --restore "$file" --yes; then
    echo "Đã khôi phục dữ liệu như trước khi chạy."
  else
    echo "KHÔI PHỤC THẤT BẠI. Chạy tay: bash $0 --restore $file"
  fi
  exit 1
}
trap restore_on_exit EXIT
trap 'exit 130' INT TERM

step "Làm sạch và chạy migration"
drop_schema
tool npm run --silent db:migrate | tail -n 2

step "Nạp dữ liệu mẫu và kịch bản hội đồng"
tool npm run --silent db:seed > /dev/null
# Trả hiệu chuẩn trước khi dựng kịch bản: lượng còn trong chai đang lắp ở M001 tính theo định lượng thật.
[ -z "$calibration" ] || echo "$calibration" | psql_stdin
tool npx tsx scripts/seed-defense.ts ${seed_args[@]+"${seed_args[@]}"}

step "Bật API và chuyển M001 sang thiết bị thật"
run up -d api
# Phải chờ tín hiệu đầu tiên rồi mới chuyển: máy thật mà chưa có tín hiệu nào thì hệ thống coi là mất kết
# nối, tạo cảnh báo và mở phiếu bảo trì ngay. ESP gửi heartbeat 30 giây một lần.
m001_seen() {
  [ "$(echo "SELECT last_seen_at > now() - interval '90 seconds' FROM machines
              WHERE serial_number = 'M001';" | psql_stdin -At)" = t ]
}
echo "Chờ tín hiệu từ M001 (tối đa 90 giây)…"
m001_online=false
for _ in $(seq 18); do
  if m001_seen; then
    m001_online=true
    break
  fi
  sleep 5
done
tool npx tsx scripts/prepare-device.ts --serial M001 | grep -v COMMAND_PUBLIC_KEY_HEX

# Dữ liệu đã đủ và API đã bật; kiểm kịch bản không đạt thì báo chứ không xóa đi làm lại.
trap - EXIT INT TERM

step "Chờ job của API rồi kiểm kịch bản"
check_ok=true
tool npx tsx scripts/seed-defense.ts --check || check_ok=false

if $m001_online; then
  echo "✅ M001 đang gửi tín hiệu."
else
  echo "⚠️  Không nhận được tín hiệu từ M001. Máy sẽ hiện mất kết nối và có sẵn một phiếu bảo trì tự động."
  echo "    Kiểm nguồn và Wi-Fi của máy, khi máy lên lại thì chạy lại script này để có dữ liệu sạch."
fi
if [ -n "$(docker ps -q --filter name=^sim-M001$)" ]; then
  echo "⚠️  Simulator sim-M001 đang chạy. Dừng trước khi dùng máy thật: run.sh sim-stop M001"
fi

cat << EOF

Xong. Tài khoản demo (mật khẩu: SEED_DEFAULT_PASSWORD trong $SECRETS_DIR/api.env):
  admin@scentstation.local      Super Admin — chi trả kỳ doanh thu tháng trước
  admin@maison-aurore.local     M001 slot 1 đang thuê; M002 slot 1 sắp hết hạn
  admin@huong-viet.local        M001 slot 2 đang thuê; M002 slot 2 đang ân hạn
  ops@scentstation.local, inventory@scentstation.local

Quay lại dữ liệu cũ:
  bash $here/reset-defense.sh --restore $file
EOF
if ! $check_ok; then
  echo "❌ Kịch bản CHƯA đủ — xem các dòng ❌ ở trên, đợi vài phút rồi chạy lại với --check."
  exit 1
fi
