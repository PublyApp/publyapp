import { IconLinkOff, type Icon as TablerIcon } from '@tabler/icons-react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { buttonVariants } from '~/components/ui/button.variants';
import { ErrorStateSurface } from '~/components/ui/state-surface';

type InvalidLinkViewProps = {
	/** One-line, context-specific reason (verify-email vs reset-password). */
	description: string;
	/**
	 * Primary CTA destination — the screen that can issue a fresh link. Omit
	 * for contexts where the recipient can't self-serve a new link (e.g. an
	 * invitation, which only a workspace admin can reissue) — "Back to login"
	 * then renders alone as the primary action.
	 */
	requestNewLinkHref?: string;
	/** Icon override — defaults to the dead-link glyph shared by verify-email/reset-password. */
	icon?: TablerIcon;
	title?: string;
	testId?: string;
};

/**
 * Shared A6 "invalid or expired link" composition, reused by the verify-email
 * and reset-password token landings, and the accept-invitation invalid state.
 * Rendered through the shared state adapter (radan-ui ErrorState), no card.
 */
export const InvalidLinkView = ({
	description,
	requestNewLinkHref,
	icon,
	title,
	testId = 'auth-invalid-link-view',
}: InvalidLinkViewProps) => {
	const { t } = useTranslation('common');

	return (
		<div data-testid={testId}>
			<ErrorStateSurface
				icon={icon ?? IconLinkOff}
				tone="warning"
				scale="page"
				title={title ?? t('invalid-link-title')}
				description={description}
				actions={
					<>
						{requestNewLinkHref ? (
							<Link
								to={requestNewLinkHref}
								className={buttonVariants({ variant: 'default' })}
							>
								{t('request-a-new-link')}
							</Link>
						) : null}
						<Link
							to="/login"
							className={buttonVariants({
								variant: requestNewLinkHref ? 'outline' : 'default',
							})}
						>
							{t('back-to-login')}
						</Link>
					</>
				}
			/>
		</div>
	);
};
