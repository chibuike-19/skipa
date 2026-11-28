// Connector registry (AD §6.7 "Adding a connector", step 5).
import type { PosConnector } from './connector.ts';
import { genericCsv } from './generic-csv/connector.ts';
import { createMockPos, MockPosState } from './mock-pos/connector.ts';

export type ConnectorRegistry = (key: string) => PosConnector | undefined;

/** Shared so tests and local demos can change what mock_pos returns. */
export const mockPosState = new MockPosState();

/** mock_pos serves fictional seed data, so production never offers it. */
export function createRegistry(options: { includeMock: boolean }): ConnectorRegistry {
  const connectors: PosConnector[] = [genericCsv];
  if (options.includeMock) connectors.push(createMockPos(mockPosState));
  return (key) => connectors.find((c) => c.key === key);
}
