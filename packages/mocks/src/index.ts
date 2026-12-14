// All mock handlers. Operations without a mock answer 501 MOCK-501 (never invented data); tags
// switched to the live API in config.ts pass through to VITE_API_URL.
import type { AnyHandler } from 'msw';

import type { MockConfig } from './config.ts';
import { OPERATIONS } from './generated/operations.ts';
import { adminMocks } from './handlers/admin.ts';
import { adminBrandMocks } from './handlers/adminBrand.ts';
import { adminViewAsMocks } from './handlers/adminViewAs.ts';
import { liveNowMocks } from './handlers/liveNow.ts';
import { adminInsightsMocks } from './handlers/adminInsights.ts';
import { adminMoneyMocks } from './handlers/adminMoney.ts';
import { adminConfigMocks } from './handlers/adminConfig.ts';
import { adminOpsMocks } from './handlers/adminOps.ts';
import { adminPeopleMocks } from './handlers/adminPeople.ts';
import { adminUsersMocks } from './handlers/adminUsers.ts';
import { analyticsMocks } from './handlers/analytics.ts';
import { exportMocks } from './handlers/exports.ts';
import { privacyMocks } from './handlers/privacy.ts';
import { shopperMocks } from './handlers/shoppers.ts';
import { brandingMocks } from './handlers/branding.ts';
import { catalogueMocks } from './handlers/catalogue.ts';
import { exitMocks } from './handlers/exit.ts';
import { reconMocks } from './handlers/recon.ts';
import { receiptsMocks } from './handlers/receipts.ts';
import { settingsMocks } from './handlers/settings.ts';
import { homeMocks } from './handlers/home.ts';
import { platformMocks } from './handlers/platform.ts';
import { createStreamHandler } from './handlers/realtime.ts';
import { shoppingMocks } from './handlers/shopping.ts';
import { stagingProductsHandler } from './handlers/stagingProducts.ts';
import { storeMocks } from './handlers/store.ts';
import { supportMocks } from './handlers/support.ts';
import { fallbackHandlers, type MockDefinition } from './http.ts';

export const MOCKS: readonly MockDefinition[] = [
  ...platformMocks,
  ...homeMocks,
  ...shoppingMocks,
  ...supportMocks,
  ...exitMocks,
  ...storeMocks,
  ...catalogueMocks,
  ...settingsMocks,
  ...receiptsMocks,
  ...reconMocks,
  ...brandingMocks,
  ...analyticsMocks,
  ...exportMocks,
  ...shopperMocks,
  ...privacyMocks,
  ...adminMocks,
  ...adminPeopleMocks,
  ...adminMoneyMocks,
  ...adminInsightsMocks,
  ...adminOpsMocks,
  ...adminUsersMocks,
  ...adminConfigMocks,
  ...adminBrandMocks,
  ...adminViewAsMocks,
  ...liveNowMocks,
];

/** Operation IDs served by a mock (the stream included). */
export const MOCKED_OPERATIONS = new Set<string>([...MOCKS.map((m) => m.operationId), 'stream']);

export function handlersFor(config: Pick<MockConfig, 'liveTags'>): AnyHandler[] {
  const mocked = MOCKS.filter((m) => !config.liveTags.has(OPERATIONS[m.operationId].tag)).map(
    (m) => m.handler,
  );
  // Without a global EventSource (plain Node) the stream is left to the 501 fallback.
  const stream =
    config.liveTags.has(OPERATIONS.stream.tag) || typeof globalThis.EventSource === 'undefined'
      ? []
      : [createStreamHandler()];
  return [...mocked, stagingProductsHandler, ...stream, ...fallbackHandlers(config.liveTags)];
}

export { readMockConfig, LIVE_TAGS, type MockConfig, type MockEnv } from './config.ts';
export { SCENARIOS, getScenario, setScenario, isScenario, type Scenario } from './scenarios.ts';
export {
  emailedTo,
  getTicket,
  lastHelpFeedback,
  storeReplies,
  ticketMessages,
  ticketsOpened,
  exitReceipt,
  ratingFor,
  reportedUnknownBarcodes,
  resetState,
  settlePayment,
  storeActsOnRefund,
  viewAsToken,
  type UnknownBarcode,
} from './state.ts';
export { resolvesMismatch } from './handlers/store.ts';
export { OTP } from './handlers/platform.ts';
export { TOTP } from './admin.ts';
export { storeCatalogue } from './catalogue.ts';
export {
  BRANCHES,
  CATALOGUE_PRODUCTS,
  gs1CheckDigit,
  HEAD_OFFICE,
  OPEN_MISMATCH_ID,
  ORG,
  STAFF,
  SHOPPER,
  SHOPPER_RECEIPTS,
  SHOPPER_TICKETS,
} from './seed.ts';
export { MAX_CODE_ATTEMPTS } from './state.ts';
