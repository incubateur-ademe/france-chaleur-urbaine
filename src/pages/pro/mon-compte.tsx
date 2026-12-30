import dynamic from 'next/dynamic';
import { useQueryState } from 'nuqs';

import ProfileForm from '@/components/connexion/ProfileForm';
import SimplePage from '@/components/shared/page/SimplePage';
import Button from '@/components/ui/Button';
import Image from '@/components/ui/Image';
import Loader from '@/components/ui/Loader';
import { useAuthentication } from '@/modules/auth/client/hooks';
import { canRequestAccess } from '@/modules/permissions/access';
import RequestAccess from '@/modules/permissions/client/RequestAccess';
import trpc from '@/modules/trpc/client';
import EmailSignatureForm from '@/modules/users/client/preferences/EmailSignatureForm';
import NotificationPreferencesForm from '@/modules/users/client/preferences/NotificationPreferencesForm';
import { roles } from '@/modules/users/constants';
import { withAuthentication } from '@/server/authentication';
import { userRolesWithPermissions } from '@/types/enum/UserRole';

const PermissionsView = dynamic(() => import('@/modules/permissions/client/PermissionsView'), { loading: () => <Loader />, ssr: false });
const tabs = [
  ['profil', 'Profil', 'profile'],
  ['perimetre', 'Mon périmètre', 'pin'],
  ['notifications', 'Notifications', 'bell'],
] as const;

function AccountAccess({ email }: { email: string }) {
  const { session } = useAuthentication();
  const reset = trpc.auth.resetPassword.useMutation();
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl! mb-0!">Accès</h2>
      <label className="fr-label">
        Email
        <input className="fr-input mt-2" value={email} readOnly type="email" />
      </label>
      <label className="fr-label">
        Mot de passe
        <input className="fr-input mt-2" value="**********************" readOnly />
      </label>
      <Button
        className="self-end"
        priority="secondary"
        disabled={session?.impersonating || reset.isPending || reset.isSuccess}
        onClick={() => reset.mutate({ email })}
      >
        Modifier le mot de passe
      </Button>
      {reset.isSuccess && <p role="status">Un lien de réinitialisation vous a été envoyé par email.</p>}
      {reset.isError && <p role="alert">Impossible d’envoyer le lien de réinitialisation. Réessayez plus tard.</p>}
    </section>
  );
}

export default function MonComptePage() {
  const { hasRole } = useAuthentication();
  const [selected, setSelected] = useQueryState('onglet', { defaultValue: 'profil' });
  const showPermissions = !!hasRole('admin') || userRolesWithPermissions.some((role) => hasRole(role));
  const { data: profile, isError } = trpc.users.getProfile.useQuery();
  const tab = selected === 'notifications' ? 'notifications' : selected === 'perimetre' && showPermissions ? 'perimetre' : 'profil';
  const showCount = showPermissions && tab !== 'profil';
  const { data: perimeter } = trpc.permissions.perimeter.useQuery(undefined, { enabled: showCount });
  const count = perimeter?.filter((p) => p.network).length;
  return (
    <SimplePage title="Mon compte" mode="authenticated">
      <div className={tab === 'perimetre' ? 'bg-(--background-alt-grey)' : 'bg-white'}>
        <div className="mx-auto max-w-[80.5rem] px-4 sm:px-6 py-6 sm:py-12">
          {isError ? (
            <p role="alert">Impossible de charger votre compte.</p>
          ) : !profile ? (
            <Loader />
          ) : (
            <>
              <header className="flex items-center gap-2 mb-6">
                <span
                  aria-hidden
                  className="grid place-items-center shrink-0 rounded-full bg-[#ececfe] size-14 sm:w-26 sm:h-22 font-bold text-xl sm:text-4xl uppercase text-[#000091]"
                >
                  {profile.first_name?.[0]}
                  {profile.last_name?.[0]}
                </span>
                <div className="min-w-0 wrap-anywhere">
                  <h1 className="mb-2!">{[profile.first_name, profile.last_name].filter(Boolean).join(' ') || 'Mon compte'}</h1>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="fr-badge fr-badge--info fr-badge--no-icon">{roles[profile.role]}</span>
                    {profile.email}
                    {showCount && !!count && (
                      <span>{count === 1 ? '1 réseau de chaleur assigné' : `${count} réseaux de chaleur assignés`}</span>
                    )}
                  </div>
                </div>
              </header>
              <nav aria-label="Mon compte" className="relative flex gap-1 sm:gap-2 sm:px-4 -mb-px">
                {tabs.map(([id, label, icon]) =>
                  id === 'perimetre' && !showPermissions ? null : (
                    <button
                      type="button"
                      key={id}
                      aria-current={tab === id ? 'page' : undefined}
                      onClick={() => void setSelected(id)}
                      className={`flex flex-1 sm:flex-none flex-col sm:flex-row justify-center items-center gap-1 sm:gap-2 min-h-10 py-1 px-1 sm:px-4 text-sm sm:text-base font-bold border ${tab === id ? 'border-(--border-default-grey) border-t-2 border-t-[#000091] border-b-white bg-white text-[#000091]' : 'border-transparent bg-[#e3e3fd]'}`}
                    >
                      <Image alt="" width={16} height={16} src={`/icons/account/${icon}${tab === id ? '-active' : ''}.svg`} />
                      {label}
                    </button>
                  )
                )}
              </nav>
              <div className="border border-(--border-default-grey) bg-white p-4 sm:p-6">
                {tab === 'profil' && (
                  <div className="grid gap-6 md:grid-cols-2">
                    <section className="min-w-0">
                      <h2 className="text-xl! mb-4!">Informations personnelles</h2>
                      <ProfileForm />
                      {hasRole('professionnel') && canRequestAccess(profile.structure_type) && (
                        <div className="mt-4">
                          <RequestAccess />
                        </div>
                      )}
                    </section>
                    <div className="min-w-0 space-y-6">
                      <AccountAccess email={profile.email} />
                      {showPermissions && (
                        <section>
                          <h2 className="text-xl! mb-4!">Signature des emails</h2>
                          <EmailSignatureForm />
                        </section>
                      )}
                    </div>
                  </div>
                )}
                {tab === 'notifications' && <NotificationPreferencesForm />}
                {tab === 'perimetre' && <PermissionsView />}
              </div>
            </>
          )}
        </div>
      </div>
    </SimplePage>
  );
}

export const getServerSideProps = withAuthentication();
