// Scan store QR (SH-F10 10.2, SH-01): the in-app camera reads the entrance QR and opens that store.
// Native BarcodeDetector when it reads QR codes; otherwise the self-hosted zxing reader
// (@skipa/scan, brief §11). No frames are kept or sent.
import { Button, Feedback, SkipaHeader, State } from '@skipa/ui';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { createDetector } from '@skipa/scan/detector';

import { en } from '../i18n/en.ts';
import { parseStoreQr } from '../lib/qr.ts';

type Camera = 'starting' | 'ready' | 'denied' | 'none';

function ScanStore() {
  const navigate = useNavigate();
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<Camera>('starting');
  const [notSkipa, setNotSkipa] = useState(false);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function start(): Promise<void> {
      if (!('mediaDevices' in navigator)) {
        setCamera('none');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (error) {
        setCamera(
          error instanceof DOMException && error.name === 'NotFoundError' ? 'none' : 'denied',
        );
        return;
      }
      if (stopped || video.current === null) return;
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      setCamera('ready');
      const detector = await createDetector(['qr_code']);
      const tick = async (): Promise<void> => {
        if (stopped || video.current === null) return;
        const found = await detector.detect(video.current).catch(() => []);
        for (const { rawValue } of found) {
          const code = parseStoreQr(rawValue);
          if (code !== null) {
            stopped = true;
            void navigate({ to: '/q/$qrCode', params: { qrCode: code }, search: { from: 'home' } });
            return;
          }
          setNotSkipa(true);
        }
        // About 6 reads a second is plenty for a large printed QR and spares the battery.
        timer = setTimeout(() => void tick(), 160);
      };
      void tick();
    }
    void start();
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      for (const t of stream?.getTracks() ?? []) t.stop();
    };
  }, [navigate]);

  return (
    <>
      <SkipaHeader
        title={en.scanStore.title}
        onBack={() => {
          router.history.back();
        }}
        copy={{ back: en.header.back }}
      />
      {camera === 'denied' || camera === 'none' ? (
        <main className="flex flex-1 flex-col justify-center">
          <State
            art="error"
            title={camera === 'denied' ? en.scanStore.deniedTitle : en.scanStore.noCameraTitle}
            body={camera === 'denied' ? en.scanStore.deniedBody : en.scanStore.noCameraBody}
          />
          <div className="p-4">
            <Button
              variant="secondary"
              size="lg"
              full
              label={en.common.goHome}
              onClick={() => void navigate({ to: '/' })}
            />
          </div>
        </main>
      ) : (
        <main className="relative flex flex-1 flex-col items-center justify-center gap-6 overflow-hidden bg-inverse p-6 text-center text-inverse">
          <video
            ref={video}
            muted
            playsInline
            aria-hidden
            className="absolute inset-0 size-full object-cover opacity-80"
          />
          <div aria-hidden className="relative size-[220px]">
            {[
              'top-0 left-0 border-t-[5px] border-l-[5px] rounded-tl-[16px]',
              'top-0 right-0 border-t-[5px] border-r-[5px] rounded-tr-[16px]',
              'bottom-0 left-0 border-b-[5px] border-l-[5px] rounded-bl-[16px]',
              'right-0 bottom-0 border-r-[5px] border-b-[5px] rounded-br-[16px]',
            ].map((c) => (
              <span key={c} className={`absolute size-[44px] border-(--white) ${c}`} />
            ))}
          </div>
          <p className="t-body-strong relative m-0" aria-live="polite">
            {camera === 'starting' ? en.scanStore.starting : en.scanStore.point}
          </p>
          <p className="t-caption relative m-0 opacity-90">{en.scanStore.note}</p>
          {notSkipa && (
            <Feedback
              kind="toast"
              tone="warning"
              title={en.scanStore.notSkipa}
              className="relative"
            />
          )}
        </main>
      )}
    </>
  );
}

export const Route = createFileRoute('/scan-store')({ component: ScanStore });
