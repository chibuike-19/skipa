// Avatar picker (SH-F10 10.7, D-13, SH-29): 5 market-basket characters, shown only to the shopper.
import { unwrap } from '@skipa/api-client';
import { Avatar, AVATARS, avatarBackdrop, Button, SkipaHeader, type AvatarId } from '@skipa/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { track } from '../analytics.ts';
import { api } from '../api.ts';
import { describeError } from '../errors.tsx';
import { en } from '../i18n/en.ts';
import { ME_KEY, useSession, type Shopper } from '../session.tsx';

const IDS = Object.keys(AVATARS) as AvatarId[];

function Picker({ shopper }: { shopper: Shopper }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [pick, setPick] = useState<AvatarId>(shopper.avatar);
  const save = useMutation({
    mutationFn: (avatar: AvatarId) => unwrap(api.PATCH('/v1/me', { body: { avatar } })),
    onSuccess: (me) => {
      queryClient.setQueryData(ME_KEY, me);
      track('avatar_changed', { avatar: me.avatar }, { screen: 'avatar' });
      void navigate({ to: '/profile' });
    },
  });
  const a = AVATARS[pick];
  return (
    <>
      <SkipaHeader
        title={en.avatar.title}
        onBack={() => void navigate({ to: '/profile' })}
        copy={{ back: en.header.back }}
      />
      <div
        style={{ background: avatarBackdrop(pick) }}
        className="flex h-[372px] flex-none items-center justify-center pb-4"
      >
        <Avatar avatar={pick} size={280} decorative />
      </div>
      <main className="relative -mt-6 flex flex-1 flex-col gap-4 rounded-t-xl bg-surface px-4 pt-5 pb-4">
        <div className="flex flex-col gap-[2px]">
          <h1 className="t-h2 m-0">{`${a.name} the ${a.what}`}</h1>
          <span className="t-caption text-muted">{en.avatar.lines[pick]}</span>
        </div>
        <div role="radiogroup" aria-label={en.avatar.group} className="flex justify-between">
          {IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === pick}
              aria-label={`${AVATARS[id].name} the ${AVATARS[id].what}`}
              onClick={() => {
                setPick(id);
              }}
              className="border-0 bg-transparent p-0 leading-none"
            >
              <Avatar avatar={id} size={58} selected={id === pick} decorative />
            </button>
          ))}
        </div>
        <span className="t-caption text-muted">{en.avatar.privacy}</span>
        {save.isError && (
          <p role="alert" className="t-caption m-0 text-status-error-text">
            {describeError(save.error).body}
          </p>
        )}
        <div className="mt-auto">
          <Button
            variant="pay"
            size="lg"
            full
            label={en.avatar.save}
            loading={save.isPending}
            loadingLabel={en.avatar.saving}
            disabled={pick === shopper.avatar}
            onClick={() => {
              save.mutate(pick);
            }}
          />
        </div>
      </main>
    </>
  );
}

function AvatarPage() {
  const { status, shopper } = useSession();
  if (status === 'loading') return null;
  // Guests have no avatar (D-13): Profile offers Register instead.
  if (shopper === null) return <Navigate to="/profile" replace />;
  return <Picker shopper={shopper} />;
}

export const Route = createFileRoute('/profile/avatar')({ component: AvatarPage });
