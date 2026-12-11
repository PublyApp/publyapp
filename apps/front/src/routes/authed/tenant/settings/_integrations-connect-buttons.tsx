import { IconPlugConnected } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import {
	connectableProviders,
	type ConnectDrawerKey,
} from '~/lib/providers/provider-descriptors';

/** The connect buttons of the providers the operator has not switched off: the
 * wire name the switch uses, the drawer each opens and its label. Bluesky is
 * the primary action. */
export const ConnectButtons = ({
	disabledProviders,
	disabled,
	onOpen,
}: {
	disabledProviders: ReadonlySet<string>;
	disabled: boolean;
	onOpen: (key: ConnectDrawerKey) => void;
}) => {
	const { t } = useTranslation('settings');
	const buttons = connectableProviders();

	return (
		<div className="flex flex-wrap justify-end gap-2">
			{buttons.flatMap((button) =>
				disabledProviders.has(button.provider)
					? []
					: [
							<Button
								key={button.provider}
								type="button"
								variant={button.primary ? 'default' : 'outline'}
								disabled={disabled}
								onClick={() => onOpen(button.drawer)}
							>
								<IconPlugConnected aria-hidden="true" className="size-4" />
								{t(button.labelKey)}
							</Button>,
						],
			)}
		</div>
	);
};
