/** Caddy + Mosquitto thật: WSS chuyển lệnh/phản hồi và giữ xác thực, ACL, MQTT/TLS của ESP. */
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConnectionOptions } from 'node:tls';
import type { ClientOptions } from 'ws';
import { connectAsync, type IClientOptions, type MqttClient } from 'mqtt';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temporaryRoot = join(root, '.tmp');
const id = `mqtt-wss-${randomUUID().slice(0, 8)}`;
const broker = `${id}-broker`;
const proxy = `${id}-proxy`;
const images = { mqtt: 'eclipse-mosquitto:2.0.20', caddy: 'caddy:2.8.4-alpine' };
const clients: MqttClient[] = [];
const base = 'scentstation/M001/test';
let fixtures: string;
let ca: Buffer;
let wsUrl: string;
let tlsUrl: string;
let tcpUrl: string;
let logFailures = true;

function docker(...args: string[]) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 120_000, stdio: 'pipe' });
}
function mount(source: string, target: string, readonly = true) {
  return `type=bind,source=${source},target=${target}${readonly ? ',readonly' : ''}`;
}
function port(container: string, internal: number) {
  return docker('port', container, `${internal}/tcp`).trim().split(':').at(-1)!;
}
async function client(url: string, username?: string, password = 'infra-test-only') {
  const options: IClientOptions = {
    username,
    password: username ? password : undefined,
    reconnectPeriod: 0,
    connectTimeout: 5000,
    protocolVersion: 4,
    ca,
    servername: 'localhost',
    wsOptions: { ca, servername: 'localhost', headers: { Host: 'localhost' } } as ClientOptions &
      ConnectionOptions,
  };
  const connected = await connectAsync(url, options);
  clients.push(connected);
  return connected;
}

beforeAll(async () => {
  mkdirSync(temporaryRoot, { recursive: true });
  fixtures = mkdtempSync(join(temporaryRoot, 'mqtt-websocket-'));
  chmodSync(fixtures, 0o755);
  // Chứng chỉ chỉ tồn tại trong test; client vẫn xác minh CA và hostname, không tắt TLS verify.
  execFileSync(
    process.env['OPENSSL_BIN'] ?? 'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
      '-keyout',
      join(fixtures, 'server.key'),
      '-out',
      join(fixtures, 'server.crt'),
    ],
    { stdio: 'pipe' },
  );
  chmodSync(join(fixtures, 'server.key'), 0o644);
  ca = readFileSync(join(fixtures, 'server.crt'));
  for (const image of Object.values(images)) docker('pull', image);
  for (const [index, username] of ['observer', 'backend', 'machine-M001'].entries()) {
    docker(
      'run',
      '--rm',
      '--mount',
      mount(fixtures, '/fixtures', false),
      images.mqtt,
      'mosquitto_passwd',
      '-b',
      ...(index === 0 ? ['-c'] : []),
      '/fixtures/passwd',
      username,
      'infra-test-only',
    );
  }
  writeFileSync(
    join(fixtures, 'acl'),
    [
      'user observer',
      `topic read ${base}/#`,
      'user backend',
      'topic readwrite scentstation/#',
      'user machine-M001',
      `topic read ${base}/command`,
      `topic write ${base}/result`,
      '',
    ].join('\n'),
  );
  // Giống staging: broker hạ quyền xuống UID mosquitto, file tài khoản chỉ user đó đọc được.
  docker(
    'run',
    '--rm',
    '--mount',
    mount(fixtures, '/fixtures', false),
    images.mqtt,
    'sh',
    '-c',
    'chown mosquitto:mosquitto /fixtures/passwd /fixtures/acl && chmod 0700 /fixtures/passwd /fixtures/acl',
  );
  docker('network', 'create', id);
  docker(
    'run',
    '-d',
    '--name',
    broker,
    '--network',
    id,
    '--network-alias',
    'mqtt',
    '-p',
    '127.0.0.1::1883',
    '-p',
    '127.0.0.1::8883',
    '--mount',
    mount(join(root, 'infra/staging/mosquitto/mosquitto.conf'), '/mosquitto/config/mosquitto.conf'),
    '--mount',
    mount(fixtures, '/mosquitto/certs'),
    '--mount',
    mount(fixtures, '/mosquitto/secrets'),
    images.mqtt,
  );
  tcpUrl = `mqtt://127.0.0.1:${port(broker, 1883)}`;
  tlsUrl = `mqtts://127.0.0.1:${port(broker, 8883)}`;

  const adapted = docker(
    'run',
    '--rm',
    ...Object.entries({
      ACME_EMAIL: 'infra@example.org',
      MQTT_HOST: 'localhost',
      ADMIN_HOST: 'admin.localhost',
      KIOSK_HOST: 'kiosk.localhost',
      API_HOST: 'api.localhost',
      APEX_HOST: 'site.localhost',
    }).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
    '--mount',
    mount(join(root, 'infra/staging/Caddyfile'), '/etc/caddy/Caddyfile'),
    images.caddy,
    'caddy',
    'adapt',
    '--config',
    '/etc/caddy/Caddyfile',
    '--adapter',
    'caddyfile',
  );
  const configuration = JSON.parse(adapted) as {
    apps: {
      tls: unknown;
      http: {
        servers: Record<
          string,
          {
            automatic_https?: { disable: boolean };
            tls_connection_policies?: Record<string, unknown>[];
          }
        >;
      };
    };
  };
  // Dùng nguyên route từ Caddyfile production; chỉ thay cấp chứng chỉ ACME bằng chứng chỉ test.
  configuration.apps.tls = {
    certificates: {
      load_files: [{ certificate: '/fixtures/server.crt', key: '/fixtures/server.key' }],
    },
  };
  for (const server of Object.values(configuration.apps.http.servers)) {
    server.automatic_https = { disable: true };
    server.tls_connection_policies ??= [{}];
  }
  writeFileSync(join(fixtures, 'caddy.json'), JSON.stringify(configuration));
  docker(
    'run',
    '-d',
    '--name',
    proxy,
    '--network',
    id,
    '-p',
    '127.0.0.1::443',
    '--mount',
    mount(fixtures, '/fixtures'),
    images.caddy,
    'caddy',
    'run',
    '--config',
    '/fixtures/caddy.json',
  );
  wsUrl = `wss://127.0.0.1:${port(proxy, 443)}/mqtt`;
  await vi.waitFor(() => client(wsUrl, 'observer'), { timeout: 15_000, interval: 200 });
  logFailures = false;
}, 120_000);

afterEach(({ task }) => {
  if (task.result?.state === 'fail') logFailures = true;
});

afterAll(async () => {
  await Promise.all(clients.map((connected) => connected.endAsync(true)));
  for (const name of [proxy, broker]) {
    try {
      if (logFailures) {
        const logs = spawnSync('docker', ['logs', name], { encoding: 'utf8' });
        console.info(logs.stdout, logs.stderr);
      }
    } catch {
      /* Setup có thể chưa tạo container. */
    }
    try {
      docker('rm', '-f', '-v', name);
    } catch {
      /* Có thể chưa được tạo nếu setup lỗi. */
    }
  }
  try {
    docker('network', 'rm', id);
  } catch {
    /* Tương tự container. */
  }
  // Chỉ xóa thư mục test do mkdtemp tạo bên trong .tmp của workspace.
  if (fixtures && resolve(fixtures).startsWith(`${temporaryRoot}${sep}mqtt-websocket-`))
    rmSync(fixtures, { recursive: true, force: true });
}, 30_000);

it('WSS nhận cả lệnh và phản hồi; ESP vẫn dùng MQTT/TLS 8883 và backend dùng MQTT 1883', async () => {
  const observer = await client(wsUrl, 'observer');
  const backend = await client(tcpUrl, 'backend');
  const device = await client(tlsUrl, 'machine-M001');
  const received: { topic: string; payload: string }[] = [];
  observer.on('message', (topic, payload) => received.push({ topic, payload: payload.toString() }));
  await observer.subscribeAsync(`${base}/#`, { qos: 1 });
  const command = JSON.stringify({ command_token: randomUUID(), action: 'SHOW' });
  const reply = JSON.stringify({
    command_token: JSON.parse(command).command_token,
    accepted: true,
  });
  await backend.publishAsync(`${base}/command`, command, { qos: 1, retain: false });
  await device.publishAsync(`${base}/result`, reply, { qos: 0, retain: false });
  await expect
    .poll(() => received)
    .toEqual([
      { topic: `${base}/command`, payload: command },
      { topic: `${base}/result`, payload: reply },
    ]);
});

it('WSS từ chối anonymous và mật khẩu sai', async () => {
  await expect(client(wsUrl)).rejects.toThrow();
  await expect(client(wsUrl, 'observer', 'wrong-infra-test-password')).rejects.toThrow();
});

it('tài khoản chỉ đọc không thể phát lệnh; ACL không cho xem máy khác', async () => {
  const observer = await client(wsUrl, 'observer');
  const backend = await client(tcpUrl, 'backend');
  const seen: string[] = [];
  observer.on('message', (_topic, payload) => seen.push(payload.toString()));
  await observer.subscribeAsync('scentstation/+/test/#', { qos: 1 });
  await observer.publishAsync(`${base}/command`, 'unauthorized-command', { qos: 1 });
  await backend.publishAsync('scentstation/M002/test/result', 'other-machine', { qos: 1 });
  await backend.publishAsync(`${base}/result`, 'allowed-marker', { qos: 1 });
  await expect.poll(() => seen).toEqual(['allowed-marker']);
});
