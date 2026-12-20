import { useMemo, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { formatDate, formatNumber } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import {
  type SealStroke,
  BOTTLE_SEAL,
  BOX_SEAL,
  clip,
  displaySealCode,
  paginate,
  sealEmblem,
  sealWaves,
  wrapLines,
} from './sealArt';

/**
 * Tem in cho luồng brand tự chiết (ADR-0061): tem chai hai nửa và tem dán thùng chai rỗng.
 *
 * Trong modal chỉ là bản xem trước. Bản in nằm ở một nút gốc riêng gắn thẳng vào `body` (ngoài modal) và
 * chia sẵn từng trang A4, vì modal là phần tử `position: fixed` — in thẳng từ đó thì chỉ ra được trang đầu.
 */

const MONO = 'Consolas, "Cascadia Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const SANS = '"Segoe UI", system-ui, -apple-system, Roboto, sans-serif';

export interface BottleSeal {
  readonly code: string;
  readonly no: number;
  readonly total: number;
  readonly brandName: string;
  readonly issueId: string;
  readonly receivedAt?: string | null;
}

export interface BoxSeal {
  readonly code: string;
  readonly issueId: string;
  readonly issuedAt?: string | null;
  readonly brandName: string;
  readonly shippingAddress?: string | null;
  readonly quantity: number;
  readonly plannedVolumeMl?: number | null;
}

function PrintRoot({
  rootRef,
  children,
}: {
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly children: ReactNode;
}) {
  return createPortal(
    <div ref={rootRef} className="seal-sheet-root" aria-hidden="true">
      {children}
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ tem chai ------------------------- */

const pad2 = (n: number) => String(n).padStart(2, '0');

function Marker({ x, text }: { readonly x: number; readonly text: string }) {
  const W = BOTTLE_SEAL.width;
  return (
    <g>
      <line x1={x} y1={0} x2={x} y2={W} stroke="#111" strokeWidth={0.22} strokeDasharray=".7 .5" />
      <rect x={x - 1.25} y={4.6} width={2.5} height={10.8} fill="#fff" />
      <text
        transform={`translate(${x + 0.55},10) rotate(-90)`}
        fontSize={1.45}
        fontWeight={700}
        textAnchor="middle"
        letterSpacing={0.15}
      >
        {text}
      </text>
      <polygon points={`${x - 1},0 ${x + 1},0 ${x},1.3`} fill="#111" />
      <polygon points={`${x - 1},${W} ${x + 1},${W} ${x},${W - 1.3}`} fill="#111" />
    </g>
  );
}

function Emblem({ strokes }: { readonly strokes: readonly SealStroke[] }) {
  return (
    <g>
      {strokes.map((s, i) => (
        <path key={i} d={s.d} fill="none" stroke={s.stroke} strokeWidth={s.width} />
      ))}
    </g>
  );
}

/** Nội dung một tem chai theo toạ độ mm: x dọc theo dải (0 = đầu cuống), y theo chiều rộng 20 mm. */
function BottleSealArt({ seal, clipId }: { readonly seal: BottleSeal; readonly clipId: string }) {
  const { t } = useI18n();
  const { width: H, length: L, cut, shoulder, capEdge } = BOTTLE_SEAL;
  const code = displaySealCode(seal.code);
  const X = 39.4;
  const R = 71;
  const neckMid = (shoulder + capEdge - 6) / 2 + 0.4;
  const capMid = (capEdge + 6 + L) / 2;
  const received = seal.receivedAt ? formatDate(seal.receivedAt) : '';
  const emblem = useMemo(() => sealEmblem(seal.code), [seal.code]);
  const waves = useMemo(() => sealWaves(seal.code), [seal.code]);
  return (
    <g fontFamily={SANS} fill="#111">
      <defs>
        <clipPath id={`${clipId}-stub`}>
          <rect x={0} y={0} width={cut} height={H} />
        </clipPath>
        <clipPath id={`${clipId}-strip`}>
          <rect x={cut} y={0} width={L - cut} height={H} />
        </clipPath>
      </defs>

      {/* Cuống — brand giữ */}
      <g clipPath={`url(#${clipId}-stub)`}>
        <rect width={cut} height={H} fill="#fff" />
        <Emblem strokes={emblem} />
        <text x={1.8} y={3.3} fontSize={1.4} fontWeight={700} letterSpacing={0.3}>
          {t('ui.sealStubHeader')}
        </text>
        <line x1={1.8} y1={4.2} x2={16} y2={4.2} stroke="#111" strokeWidth={0.2} />
        <text x={1.8} y={8.9} fontSize={3.6} fontWeight={800}>
          #{pad2(seal.no)}
          <tspan fontSize={1.7} fontWeight={400} fill="#555" dx={1}>
            / {seal.total}
          </tspan>
        </text>
        <text x={1.8} y={12.1} fontSize={2.1} fontWeight={700} fontFamily={MONO}>
          {code}
        </text>
        <text x={1.8} y={14.6} fontSize={1.3} fill="#444">
          {received ? t('ui.sealStubIssueReceived', { date: received }) : t('ui.sealStubIssue')}
        </text>
        <text x={1.8} y={16.7} fontSize={1.42} fontFamily={MONO}>
          {seal.issueId.slice(0, 19)}
        </text>
        <text x={1.8} y={18.7} fontSize={1.42} fontFamily={MONO}>
          {seal.issueId.slice(19)}
        </text>
      </g>

      {/* Dải dán chai: thân → cổ → nắp */}
      <g clipPath={`url(#${clipId}-strip)`}>
        <rect x={cut} width={L - cut} height={H} fill="#fff" />
        <Emblem strokes={emblem} />
        <text x={X} y={3.3} fontSize={1.4} fontWeight={700} letterSpacing={0.4}>
          {t('ui.sealStripTitle')}
        </text>
        <text x={R} y={3.3} fontSize={1.6} fontWeight={700} textAnchor="end">
          #{pad2(seal.no)}/{seal.total}
        </text>
        <line x1={X} y1={4.2} x2={R} y2={4.2} stroke="#111" strokeWidth={0.2} />
        <text x={X} y={8.7} fontSize={3.5} fontWeight={800} fontFamily={MONO} letterSpacing={0.12}>
          {code}
        </text>
        <text x={X} y={11.6} fontSize={1.65} fontWeight={700}>
          {clip(seal.brandName, 30)}
        </text>
        <text x={X} y={14.7} fontSize={1.35} fill="#444">
          {t('ui.sealFieldProduct')}
        </text>
        <line x1={X + 6.8} y1={14.9} x2={R} y2={14.9} stroke="#999" strokeWidth={0.15} />
        <line x1={X} y1={18} x2={X + 6} y2={18} stroke="#999" strokeWidth={0.15} />
        <text x={X + 6.4} y={17.8} fontSize={1.35} fill="#444">
          ml
        </text>
        <text x={X + 10} y={17.8} fontSize={1.35} fill="#444">
          {t('ui.sealFieldDecantDate')}
        </text>
        <line x1={X + 17.4} y1={18} x2={R} y2={18} stroke="#999" strokeWidth={0.15} />

        <Marker x={shoulder} text={t('ui.sealShoulderMark')} />
        <text x={neckMid} y={6.6} fontSize={1.3} fontWeight={800} textAnchor="middle">
          {t('ui.sealNeckInvalid')}
        </text>
        {[t('ui.sealNeckLine1'), t('ui.sealNeckLine2'), t('ui.sealNeckLine3')].map((line, i) => (
          <text
            key={i}
            x={neckMid}
            y={9.3 + i * 2.3}
            fontSize={1.25}
            textAnchor="middle"
            fill="#333"
          >
            {line}
          </text>
        ))}

        {waves.map((d, i) => (
          <path key={i} d={d} fill="none" stroke="#111" strokeWidth={0.16} />
        ))}
        <Marker x={capEdge} text={t('ui.sealCapEdgeMark')} />
        <text
          x={capMid}
          y={9.4}
          fontSize={3.6}
          fontWeight={800}
          textAnchor="middle"
          letterSpacing={0.5}
        >
          {t('ui.sealCapZone')}
        </text>
        <text x={capMid} y={12.6} fontSize={1.4} textAnchor="middle" fill="#333">
          {t('ui.sealCapWarning')}
        </text>
        <text
          x={L - 1.2}
          y={H / 2}
          fontSize={1.2}
          fill="#555"
          textAnchor="middle"
          transform={`rotate(-90 ${L - 1.2} ${H / 2})`}
        >
          {t('ui.sealCapTop')}
        </text>
      </g>

      <rect x={0} y={0} width={L} height={H} fill="none" stroke="#111" strokeWidth={0.2} />
      <line
        x1={cut}
        y1={0}
        x2={cut}
        y2={H}
        stroke="#111"
        strokeWidth={0.26}
        strokeDasharray=".7 .5"
      />
    </g>
  );
}

const sealKey = (seal: BottleSeal) => `${seal.no}-${seal.code}`;
const clipIdOf = (prefix: string, seal: BottleSeal) =>
  `${prefix}-${seal.code.replace(/[^0-9A-Za-z]/g, '')}-${seal.no}`;

/** Mỗi trang A4: 8 cột × 2 hàng tem đứng 20 × 123 mm, cuống ở đầu dưới. */
const BOTTLE_SEALS_PER_PAGE = 16;

/**
 * Tem chai: xem trước nằm ngang trong modal, bản in đứng trên A4. `printRef` lấy từ `usePrintRoot()`.
 */
export function BottleSealSheet({
  seals,
  printRef,
}: {
  readonly seals: readonly BottleSeal[];
  readonly printRef: RefObject<HTMLDivElement | null>;
}) {
  const { width: H, length: L } = BOTTLE_SEAL;
  return (
    <>
      <div className="seal-strip-preview" data-testid="seal-labels">
        {seals.map((seal) => (
          <svg
            key={sealKey(seal)}
            viewBox={`-1 -1 ${L + 2} ${H + 2}`}
            width="100%"
            role="img"
            aria-label={displaySealCode(seal.code)}
          >
            <BottleSealArt seal={seal} clipId={clipIdOf('pv', seal)} />
          </svg>
        ))}
      </div>
      <PrintRoot rootRef={printRef}>
        {paginate(seals, BOTTLE_SEALS_PER_PAGE).map((page, p) => (
          <div key={p} className="seal-sheet-page seal-sheet-page--bottles">
            {page.map((seal) => (
              <svg key={sealKey(seal)} viewBox={`0 0 ${H} ${L}`} width={`${H}mm`} height={`${L}mm`}>
                <g transform={`translate(0,${L}) rotate(-90)`}>
                  <BottleSealArt seal={seal} clipId={clipIdOf('pr', seal)} />
                </g>
              </svg>
            ))}
          </div>
        ))}
      </PrintRoot>
    </>
  );
}

/* ------------------------------------------------------------------ tem thùng ------------------------ */

function BoxSealArt({ seal }: { readonly seal: BoxSeal }) {
  const { t } = useI18n();
  const { width: W, height: H } = BOX_SEAL;
  const address = seal.shippingAddress ? wrapLines(seal.shippingAddress, 44, 2) : [];
  const issued = formatDate(seal.issuedAt ?? new Date());
  const hasPlan = seal.plannedVolumeMl != null && seal.plannedVolumeMl > 0;
  return (
    <g fontFamily={SANS} fill="#111">
      <rect width={W} height={H} fill="#fff" stroke="#111" strokeWidth={0.25} />
      <rect width={W} height={7} fill="#111" />
      <text x={3} y={4.75} fontSize={2.6} fontWeight={800} fill="#fff" letterSpacing={0.55}>
        {t('ui.boxSealTitle')}
      </text>
      <text x={W - 3} y={4.75} fontSize={2.4} fontWeight={700} fill="#fff" textAnchor="end">
        ScentStation
      </text>

      <text x={3} y={11.2} fontSize={1.9} fill="#555" letterSpacing={0.25}>
        {t('ui.boxSealCodeLabel')}
      </text>
      <text x={3} y={18.6} fontSize={6.6} fontWeight={800} fontFamily={MONO} letterSpacing={0.3}>
        {displaySealCode(seal.code)}
      </text>
      <text x={3} y={22.6} fontSize={2} fill="#333">
        {t('ui.boxSealIssue')}{' '}
        <tspan fontWeight={700} fill="#111" fontFamily={MONO} fontSize={1.95}>
          {seal.issueId}
        </tspan>
      </text>
      <line x1={3} y1={24.6} x2={64} y2={24.6} stroke="#111" strokeWidth={0.18} />
      <text x={3} y={27.9} fontSize={1.9} fill="#555" letterSpacing={0.25}>
        {t('ui.boxSealShipTo')}
      </text>
      <text x={64} y={27.9} fontSize={1.9} fill="#555" textAnchor="end" letterSpacing={0.25}>
        {t('ui.boxSealIssuedOn')}{' '}
        <tspan fontWeight={700} fill="#111" letterSpacing={0} fontSize={2.1}>
          {issued}
        </tspan>
      </text>
      <text x={3} y={31.6} fontSize={3} fontWeight={800}>
        {clip(seal.brandName, 34)}
      </text>
      {address.map((line, i) => (
        <text key={i} x={3} y={34.6 + i * 2.5} fontSize={1.95} fill="#333">
          {line}
        </text>
      ))}

      <rect
        x={67}
        y={9.5}
        width={30}
        height={28}
        rx={1}
        fill="none"
        stroke="#111"
        strokeWidth={0.35}
      />
      <text x={82} y={hasPlan ? 22.6 : 25} fontSize={11} fontWeight={800} textAnchor="middle">
        {seal.quantity}
      </text>
      <text x={82} y={hasPlan ? 27 : 30.4} fontSize={2.4} fontWeight={700} textAnchor="middle">
        {t('ui.boxSealBottles')}
      </text>
      {hasPlan && (
        <>
          <line x1={70} y1={29.4} x2={94} y2={29.4} stroke="#111" strokeWidth={0.15} />
          <text x={82} y={32.4} fontSize={1.85} fill="#333" textAnchor="middle">
            {t('ui.boxSealPlanned')}
          </text>
          <text x={82} y={35.4} fontSize={2.3} fontWeight={700} textAnchor="middle">
            {formatNumber(seal.plannedVolumeMl)} ml
          </text>
        </>
      )}

      <line x1={0} y1={39.4} x2={W} y2={39.4} stroke="#111" strokeWidth={0.18} />
      <text x={3} y={42.8} fontSize={1.8} fill="#333">
        {t('ui.boxSealPackedBy')}
      </text>
      <line x1={13.6} y1={43} x2={29} y2={43} stroke="#999" strokeWidth={0.15} />
      <text x={31} y={42.8} fontSize={1.8} fill="#333">
        {t('ui.boxSealSign')}
      </text>
      <line x1={34.6} y1={43} x2={45} y2={43} stroke="#999" strokeWidth={0.15} />
      <text x={W - 3} y={42.8} fontSize={1.75} fontWeight={700} textAnchor="end">
        {t('ui.boxSealWarning')}
      </text>

      <polygon points={`${W / 2 - 1.3},7 ${W / 2 + 1.3},7 ${W / 2},8.7`} fill="#111" />
      <polygon points={`${W / 2 - 1.3},${H} ${W / 2 + 1.3},${H} ${W / 2},${H - 1.7}`} fill="#111" />
    </g>
  );
}

/** Tem dán thùng 100 × 45 mm: xem trước trong modal, bản in một tem ở góc trên trang A4. */
export function BoxSealSheet({
  seal,
  printRef,
}: {
  readonly seal: BoxSeal;
  readonly printRef: RefObject<HTMLDivElement | null>;
}) {
  const { width: W, height: H } = BOX_SEAL;
  return (
    <>
      <svg
        className="box-seal-preview"
        data-testid="box-seal"
        viewBox={`-1 -1 ${W + 2} ${H + 2}`}
        width="100%"
        role="img"
        aria-label={displaySealCode(seal.code)}
      >
        <BoxSealArt seal={seal} />
      </svg>
      <PrintRoot rootRef={printRef}>
        <div className="seal-sheet-page">
          <svg viewBox={`0 0 ${W} ${H}`} width={`${W}mm`} height={`${H}mm`}>
            <BoxSealArt seal={seal} />
          </svg>
        </div>
      </PrintRoot>
    </>
  );
}
