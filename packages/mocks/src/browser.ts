// MSW in the browser. Apps call this only when VITE_USE_MOCKS=true, behind a dynamic import, so
// none of it reaches a production bundle.
import { setupWorker } from 'msw/browser';

import { readMockConfig, type MockEnv } from './config.ts';
import {
  exitReceipt,
  handlersFor,
  settlePayment,
  storeActsOnRefund,
  storeReplies,
} from './index.ts';
import { getScenario, initScenarioFromBrowser, isScenario, setScenario } from './scenarios.ts';

export async function startBrowserMocks(
  env: MockEnv,
  workerUrl = '/mockServiceWorker.js',
): Promise<void> {
  const config = readMockConfig(env);
  if (!config.enabled) return;
  initScenarioFromBrowser();
  const worker = setupWorker(...handlersFor(config));
  await worker.start({
    serviceWorker: { url: workerUrl },
    onUnhandledFrame: 'bypass',
    quiet: true,
  });
  // What another party would do, for journeys in the browser: the exit checker's scan marks a
  // receipt used (P1), Paystack's late answer confirms a pending payment (P3), the store
  // approves a refund and records paying it back (P4), and a manager answers a support message,
  // optionally marking it resolved (P5). `setScenario` changes what the next answer is without a
  // reload (the mocks' sessions live in the page), so one journey can meet every exit result (P6).
  (window as Window & { __skipaMocks?: unknown }).__skipaMocks = {
    exitReceipt: (receiptId: string) => exitReceipt(receiptId) !== undefined,
    settlePayment,
    storeActsOnRefund,
    storeReplies,
    setScenario: (scenario: string) => {
      if (!isScenario(scenario)) return false;
      setScenario(scenario);
      return true;
    },
  };
  // eslint-disable-next-line no-console -- dev-only notice that mocks are on
  console.info(
    `[mocks] on · scenario ${getScenario()} · live tags: ${[...config.liveTags].join(', ') || 'none'}`,
  );
}
