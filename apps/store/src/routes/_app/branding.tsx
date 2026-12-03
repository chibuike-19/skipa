// Branding (Store-B10, SD-Branding, P8; BR-01–09): how the Skipa web app looks at this store. One
// draft for the whole organisation (every branch gets the published version); the server derives
// the brand slots and refuses to publish a colour that can't be read (BR-04). Head office
// (`branding.publish`) edits; store managers see it read only.
//
// Not shown, for want of contract fields (progress log, F5 gaps): the draft's author and when it was
// saved, and the original file names and sizes of images uploaded before this visit.
import { Feedback, SkeletonTable } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { ErrorScreen } from '../../errors.tsx';
import { brandingQuery, sortVersions } from '../../features/branding/branding.ts';
import { BrandingEditor } from '../../features/branding/Editor.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useFlash } from '../../features/shell/flash.ts';
import { en } from '../../i18n/en.ts';
import { useStaff } from '../../session.ts';

const b = en.branding;

function BrandingPage() {
  const staff = useStaff();
  const scope = useBranchScope();
  const branding = useQuery(brandingQuery());
  const [done, setDone] = useFlash();

  if (staff === null) return null;
  const versions = branding.data === undefined ? null : sortVersions(branding.data);
  const source = versions?.draft ?? versions?.live;
  const store = source?.draft.displayName ?? b.yourStore;

  const body = () => {
    if (branding.isError)
      return (
        <ErrorScreen
          error={branding.error}
          onRetry={() => void branding.refetch()}
          onHome={() => void branding.refetch()}
        />
      );
    if (versions === null || branding.data === undefined)
      return <SkeletonTable label={b.loading} rows={6} />;
    // A fresh form whenever the server's draft or live version changes (saved, published, restored).
    const formKey = `${source?.id ?? 'none'}-${JSON.stringify(source?.draft ?? null)}-${source?.status ?? ''}`;
    return (
      <BrandingEditor
        key={formKey}
        versions={{ ...versions, all: [...branding.data].sort((x, y) => y.version - x.version) }}
        branches={scope.branches.map((x) => x.name)}
        mayEdit={staff.permissions.includes('branding.publish')}
        onDone={setDone}
      />
    );
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{b.title}</h1>
        <span className="t-d-body text-secondary">{b.sub(store)}</span>
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      {body()}
    </main>
  );
}

export const Route = createFileRoute('/_app/branding')({ component: BrandingPage });
