import { IconMailX } from '@tabler/icons-react';
import {
	createFileRoute,
	useLoaderData,
	useLocation,
	useNavigate,
} from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InvalidLinkView } from '~/components/auth/invalid-link-view';
import { PrecheckUnavailableView } from '~/components/auth/precheck-unavailable-view';
import type { AuthBrand } from '~/layouts/auth-layout';
import { isProblemStatus } from '~/lib/api-failure/problem-status';
import { useSetAuthBrand } from '~/lib/auth/auth-brand-context';
import { hasBrowserSessionCookie } from '~/lib/auth/auth-route-guard';
import { useHydrated } from '~/lib/hooks/use-hydrated';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import { useCurrentUserQuery } from '~/lib/query/auth';
import {
	acceptInvitation,
	loadInvitationInfo,
} from '~/lib/server/invitation-actions';
import { completeLoginRedirect } from '~/lib/server/session-actions';
import {
	forgetSelectedTenantId,
	writeSelectedTenantId,
} from '~/lib/session/selected-tenant-storage';
import {
	AUTH_SYNC_CHANNEL,
	postBroadcast,
} from '~/lib/tab-sync/broadcast-sync';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { queryParamKey } from '@org/shared-ts/lib/constants';

import { ACCEPT_INVITATION_BRAND_I18N_KEYS } from './_accept-invitation-i18n-keys';
import {
	AcceptInvitationLoading,
	AuthLookupErrorView,
	ExistingMatchView,
	ExistingSignedOutView,
	MismatchView,
	NewUserForm,
} from './_accept-invitation-views';

type InvitationLoaderData =
	| { view: 'invalid' }
	| { view: 'unavailable' }
	| {
			view: 'valid';
			token: string;
			email: string;
			roleName: string;
			userExists: boolean;
	  };

const invitationLoader = async ({
	location,
}: {
	location: { searchStr: string };
}): Promise<InvitationLoaderData> => {
	const params = new URLSearchParams(location.searchStr ?? '');
	const id = params.get(queryParamKey.accept_invitation_page.encoded_email);
	const token = params.get(queryParamKey.accept_invitation_page.token);

	if (!id || !token) {
		return { view: 'invalid' };
	}

	const result = await loadInvitationInfo({ data: { id, token } });
	if (!result.ok) {
		return {
			view: result.reason === 'unavailable' ? 'unavailable' : 'invalid',
		};
	}

	return {
		view: 'valid',
		token,
		email: result.email,
		roleName: result.roleName,
		userExists: result.userExists,
	};
};

type AuthState =
	| { status: 'checking' }
	| { status: 'anonymous' }
	| { status: 'authenticated'; email: string }
	| {
			status: 'auth-lookup-error';
			error: unknown;
			refetch: () => void;
			isRefetching: boolean;
	  };

/**
 * `useHydrated` keeps the first client render identical to the SSR render
 * (both start out `false`, so there's no hydration mismatch) — the browser
 * session-cookie check and the current-user query only run after that first
 * commit, exactly like login.tsx's isMounted gate on the submit button.
 */
const useInvitationAuthState = (): AuthState => {
	const isMounted = useHydrated();

	const hasSession = isMounted && hasBrowserSessionCookie();
	const currentUserQuery = useCurrentUserQuery({
		enabled: hasSession,
		retry: false,
		authSurface: true,
	});

	if (!isMounted) {
		return { status: 'checking' };
	}

	if (!hasSession) {
		return { status: 'anonymous' };
	}

	if (currentUserQuery.isSuccess) {
		return {
			status: 'authenticated',
			email: currentUserQuery.data?.email ?? '',
		};
	}

	if (currentUserQuery.isError) {
		const failure = toApiFailure(currentUserQuery.error);
		if (isProblemStatus(failure, 401)) {
			return { status: 'anonymous' };
		}

		return {
			status: 'auth-lookup-error',
			error: currentUserQuery.error,
			refetch: () => void currentUserQuery.refetch(),
			isRefetching: currentUserQuery.isFetching,
		};
	}

	return { status: 'checking' };
};

type BranchKind =
	| 'loading'
	| 'new-user'
	| 'existing-match'
	| 'existing-signed-out'
	| 'mismatch'
	| 'auth-lookup-error';

const resolveBranchKind = (
	loaderData: Extract<InvitationLoaderData, { view: 'valid' }>,
	authState: AuthState,
): BranchKind => {
	if (authState.status === 'checking') {
		return 'loading';
	}

	if (authState.status === 'anonymous') {
		if (loaderData.userExists) {
			return 'existing-signed-out';
		}
		return 'new-user';
	}

	if (authState.status === 'auth-lookup-error') {
		return 'auth-lookup-error';
	}

	const emailMatches =
		authState.email.trim().toLowerCase() ===
		loaderData.email.trim().toLowerCase();

	if (emailMatches) {
		return 'existing-match';
	}
	return 'mismatch';
};

export type AcceptPayload =
	| {
			mode: 'new-user';
			firstName: string;
			lastName: string;
			password: string;
	  }
	| { mode: 'existing-account' };

type AcceptInvitationActionResult = {
	sessionExpiresAt?: string;
	tenantId?: string;
	userId?: string;
};

/**
 * Shared accept → establish-session → broadcast → navigate sequence behind
 * both entry points (the new-user form submit and the "Join organization"
 * button) — mirrors login.tsx's two-step accept + completeLoginRedirect
 * dance so accepting an invitation signs the user in exactly like login does.
 */
const useAcceptInvitationSubmit = (token: string) => {
	const navigate = useNavigate();
	const { t } = useTranslation(['auth', 'common']);
	const translateResponseMessage = useResponseMessageTranslator();
	const acceptAction = useServerFn(acceptInvitation);
	const completeRedirect = useServerFn(completeLoginRedirect);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [errorMessage, setErrorMessage] = useState('');
	// The server said the session ended: the page stops offering the one-click join.
	const [sessionEnded, setSessionEnded] = useState(false);
	const [acceptedResult, setAcceptedResult] =
		useState<AcceptInvitationActionResult | null>(null);
	const [pendingRedirect, setPendingRedirect] = useState<{
		to: string;
		replace: boolean;
	} | null>(null);

	// Each committed redirect navigates once: remembering the last one handled
	// (a ref, not state) keeps a changing `navigate` identity from replaying it.
	const navigatedRedirect = useRef<typeof pendingRedirect>(null);
	useEffect(() => {
		if (!pendingRedirect || navigatedRedirect.current === pendingRedirect) {
			return;
		}
		navigatedRedirect.current = pendingRedirect;
		void navigate(pendingRedirect);
	}, [pendingRedirect, navigate]);

	const submit = async (payload: AcceptPayload) => {
		setErrorMessage('');
		setIsSubmitting(true);

		try {
			const result =
				acceptedResult ??
				((await acceptAction({
					data: { token, ...payload },
				})) as AcceptInvitationActionResult) ??
				null;
			if (!acceptedResult) {
				setAcceptedResult(result);
			}

			if (result.sessionExpiresAt !== undefined) {
				const redirect = await completeRedirect({
					data: { sessionExpiresAt: result.sessionExpiresAt },
				});

				// The tab may already be fixed on another organisation: go to the
				// accepted one when the answer names it, else to the picker.
				if (result.tenantId) {
					writeSelectedTenantId(result.tenantId);
				} else {
					forgetSelectedTenantId();
				}

				postBroadcast(AUTH_SYNC_CHANNEL, { type: 'login' });
				// Deferred navigation: the redirect target is committed here,
				// an effect performs the navigation after the next render. This
				// keeps every navigate() call out of event-handler/render-phase
				// analysis paths (tanstack-start-no-navigate-in-render) while
				// preserving exactly one navigation per successful acceptance.
				setPendingRedirect({ to: redirect.targetPath, replace: true });
				return;
			}
			// No `throw` inside try/catch: the React Compiler cannot lower
			// ThrowStatement-in-try yet and would skip this component. A
			// missing expiry is not an API failure, so surface the same
			// generic error message the old throw-and-catch produced.
			setErrorMessage(t('common:an-error-occurred'));
		} catch (error) {
			const failure = toApiFailure(error);
			setSessionEnded(
				(failure.kind === 'problem' || failure.kind === 'validation') &&
					failure.translationKey === 'invitation-session-ended',
			);
			setErrorMessage(
				getLocalizedFailureMessage(failure, {
					fallback: t('common:an-error-occurred'),
					translate: translateResponseMessage,
				}),
			);
		}
		// No try/finally: the React Compiler cannot lower finally clauses
		// yet and would skip this component.
		setIsSubmitting(false);
	};

	return { submit, isSubmitting, errorMessage, sessionEnded };
};

type ValidInvitation = Extract<InvitationLoaderData, { view: 'valid' }>;
type AcceptSubmit = ReturnType<typeof useAcceptInvitationSubmit>;

const useInvitationBranch = (
	loaderData: InvitationLoaderData,
	authState: AuthState,
) => {
	const { t } = useTranslation(['auth', 'common']);
	const branchKind =
		loaderData.view === 'valid'
			? resolveBranchKind(loaderData, authState)
			: undefined;
	const brandKeys =
		branchKind === 'new-user' ||
		branchKind === 'existing-match' ||
		branchKind === 'existing-signed-out' ||
		branchKind === 'mismatch'
			? ACCEPT_INVITATION_BRAND_I18N_KEYS[branchKind]
			: undefined;
	const brand: AuthBrand | undefined = brandKeys
		? {
				eyebrow: t('accept-invitation-brand-eyebrow'),
				headline: t(brandKeys.headline),
				subtitle: t(brandKeys.subtitle),
			}
		: undefined;

	useSetAuthBrand(brand);

	return branchKind;
};

const authenticatedEmail = (authState: AuthState) =>
	authState.status === 'authenticated' ? authState.email : '';

const InvitationBranch = ({
	branchKind,
	loaderData,
	authState,
	acceptSubmit,
}: {
	branchKind: BranchKind | undefined;
	loaderData: ValidInvitation;
	authState: AuthState;
	acceptSubmit: AcceptSubmit;
}) => {
	const location = useLocation();
	const stayOnPageHref = `${location.pathname}${location.searchStr}`;
	const loginSearch = {
		[queryParamKey.login_page.redirect_to]: stayOnPageHref,
		[queryParamKey.login_page.email]: loaderData.email,
	};
	const loginHref = `/login?${new URLSearchParams(loginSearch).toString()}`;
	const { email, roleName } = loaderData;
	const { submit, isSubmitting, errorMessage } = acceptSubmit;

	switch (branchKind) {
		case 'loading':
			return <AcceptInvitationLoading />;
		case 'auth-lookup-error':
			if (authState.status !== 'auth-lookup-error') {
				return null;
			}
			return (
				<AuthLookupErrorView
					error={authState.error}
					onRetry={authState.refetch}
					isRetrying={authState.isRefetching}
				/>
			);
		case 'new-user':
			return (
				<NewUserForm
					email={email}
					roleName={roleName}
					submit={submit}
					isSubmitting={isSubmitting}
					errorMessage={errorMessage}
				/>
			);
		case 'existing-match':
			return (
				<ExistingMatchView
					email={email}
					roleName={roleName}
					currentEmail={authenticatedEmail(authState)}
					stayOnPageHref={stayOnPageHref}
					submit={submit}
					isSubmitting={isSubmitting}
					errorMessage={errorMessage}
				/>
			);
		case 'existing-signed-out':
			return (
				<ExistingSignedOutView
					email={email}
					roleName={roleName}
					loginSearch={loginSearch}
					errorMessage={errorMessage}
				/>
			);
		case 'mismatch':
			return (
				<MismatchView
					email={email}
					roleName={roleName}
					currentEmail={authenticatedEmail(authState)}
					userExists={loaderData.userExists}
					loginHref={loginHref}
					stayOnPageHref={stayOnPageHref}
				/>
			);
		default:
			return null;
	}
};

const AcceptInvitationRoute = () => {
	const loaderData = useLoaderData({
		from: '/accept-invitation',
	}) as InvitationLoaderData;
	const authState = useInvitationAuthState();
	const { t } = useTranslation(['auth', 'common']);
	// Owned above branch selection so the acceptance result survives a branch
	// swap (r5-F2).
	const acceptSubmit = useAcceptInvitationSubmit(
		loaderData.view === 'valid' ? loaderData.token : '',
	);
	// An ended session is a signed-out visitor: sign in again, then come back.
	const effectiveAuthState: AuthState = acceptSubmit.sessionEnded
		? { status: 'anonymous' }
		: authState;
	const branchKind = useInvitationBranch(loaderData, effectiveAuthState);

	if (loaderData.view === 'unavailable') {
		return (
			<PrecheckUnavailableView testId="accept-invitation-precheck-unavailable-view" />
		);
	}

	if (loaderData.view === 'invalid') {
		return (
			<InvalidLinkView
				icon={IconMailX}
				title={t('auth-invitation-invalid')}
				description={t('auth-invitation-invalid-description')}
				testId="accept-invitation-invalid-link-view"
			/>
		);
	}

	return (
		<InvitationBranch
			branchKind={branchKind}
			loaderData={loaderData}
			authState={effectiveAuthState}
			acceptSubmit={acceptSubmit}
		/>
	);
};

export const Route = createFileRoute('/accept-invitation')({
	staticData: {
		i18nNamespaces: ['auth'],
		crumbs: 'shell',
		titleKey: 'accept-invitation-title',
	},
	loader: invitationLoader,
	component: AcceptInvitationRoute,
});
