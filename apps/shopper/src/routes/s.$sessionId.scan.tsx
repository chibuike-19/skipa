// Camera permission (SH-F01 01.6, SH-09): explain before the browser asks. The scanner itself
// (SH-F03) replaces the second half of this screen in F2.
import { Button, Feedback, Icon } from '@skipa/ui';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { useState } from 'react';

import { useStoreSession } from '../features/entry/useStoreSession.tsx';
import { StoreFrame } from '../features/home/StoreFrame.tsx';
import { en } from '../i18n/en.ts';

type Camera = 'ask' | 'asking' | 'allowed' | 'denied';

async function askForCamera(): Promise<boolean> {
  if (!('mediaDevices' in navigator)) return false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    });
    for (const t of stream.getTracks()) t.stop();
    return true;
  } catch {
    return false;
  }
}

function Scan() {
  const session = useStoreSession();
  const [camera, setCamera] = useState<Camera>('ask');
  if (session === null) return <Navigate to="/" replace />;
  const { branch } = session;
  return (
    <StoreFrame brand={branch.brand} branchName={branch.branchName} footer={false}>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <span className="flex size-[96px] items-center justify-center rounded-[28px] bg-brand-primary-subtle text-brand-primary-text">
          <Icon glyph="camera" size={48} />
        </span>
        <h1 className="t-h1 m-0">
          {camera === 'allowed' ? en.checkIn.scanNext : en.checkIn.cameraTitle}
        </h1>
        <p className="t-body-lg m-0 text-secondary">
          {camera === 'allowed' ? en.checkIn.scanNextBody : en.checkIn.cameraBody}
        </p>
        {camera === 'denied' && <Feedback kind="alert" tone="warning" title={en.errors.scan001} />}
      </main>
      {camera !== 'allowed' && (
        <div className="flex flex-col gap-2 p-4">
          <Button
            size="lg"
            full
            label={en.checkIn.allowCamera}
            loading={camera === 'asking'}
            onClick={() => {
              setCamera('asking');
              void askForCamera().then((ok) => {
                setCamera(ok ? 'allowed' : 'denied');
              });
            }}
          />
        </div>
      )}
    </StoreFrame>
  );
}

export const Route = createFileRoute('/s/$sessionId/scan')({ component: Scan });
