import type { components } from '@scentstation/contracts';
import type { MessageKey } from '@scentstation/i18n';

export type ClaimIncident = components['schemas']['RefundClaimIncident'];

/** Sự cố khách chọn ở form không cần mã (ADR-0052) — thứ tự này là thứ tự trong ô chọn. */
export const INCIDENT_LABEL: Record<ClaimIncident, MessageKey> = {
  POWER_LOSS: 'ui.claimIncidentPowerLoss',
  SCREEN_FROZEN: 'ui.claimIncidentScreenFrozen',
  NO_SPRAY: 'ui.claimIncidentNoSpray',
  OTHER: 'ui.claimIncidentOther',
};
