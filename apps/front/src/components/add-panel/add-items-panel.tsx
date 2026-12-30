import {
	AddPanel,
	type AddPanelItem,
	type AddPanelProps,
} from '@radandevist/radan-ui/add-panel';
import { IconCheck, IconMinus, IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

const ICONS = {
	add: <IconPlus aria-hidden="true" className="size-4" />,
	remove: <IconMinus aria-hidden="true" className="size-4" />,
	present: <IconCheck aria-hidden="true" className="size-4" />,
};

/** What changes with the thing added (people, organizations, accounts): its words. The rest of the panel is the same. */
export type AddItemsWords = {
	title: string;
	description: string;
	searchLabel: string;
	searchPlaceholder: string;
	loading: string;
	empty: string;
	noResult: string;
	removeLabel: (name: string) => string;
	announce: (count: number) => string;
	itemLabel: (item: AddPanelItem) => string;
	caption: (shown: number, total: number) => string;
	resultsCaption: (found: number) => string;
	moreHint: (rest: number) => string;
	partlyRefused: (added: number, refused: number) => string;
	addLabel: (count: number) => string;
	confirmTitle: (count: number) => string;
	confirmDescription: (count: number) => string;
	confirmLabel: (count: number) => string;
	failedSome: (added: number) => string;
	leaveDescription: (count: number) => string;
};

export const AddItemsPanel = ({
	words,
	icons = ICONS,
	...panel
}: Omit<AddPanelProps, 'children'> & {
	words: AddItemsWords;
	icons?: typeof ICONS;
}) => {
	const { t } = useTranslation('common');

	return (
		<AddPanel {...panel}>
			<AddPanel.Content>
				<AddPanel.Header closeLabel={t('close')}>
					<AddPanel.Title>{words.title}</AddPanel.Title>
					<AddPanel.Description>{words.description}</AddPanel.Description>
				</AddPanel.Header>
				<AddPanel.Search
					label={words.searchLabel}
					placeholder={words.searchPlaceholder}
					clearLabel={t('add-people-search-clear')}
				/>
				<AddPanel.Refused
					label={t('add-people-warning')}
					message={words.partlyRefused}
				/>
				<AddPanel.Chosen
					removeLabel={(item) => words.removeLabel(item.name)}
					showLabel={t('add-people-show-choices')}
					clearLabel={t('add-people-remove-all')}
					announce={words.announce}
				/>
				<AddPanel.List
					icons={icons}
					itemLabel={words.itemLabel}
					caption={words.caption}
					resultsCaption={words.resultsCaption}
					choicesCaption={t('add-people-my-choices')}
					chooseAllLabel={t('add-people-choose-all')}
					backLabel={t('add-people-back-to-list')}
					moreHint={words.moreHint}
					loadingLabel={words.loading}
				>
					<AddPanel.List.Empty>{words.empty}</AddPanel.List.Empty>
					<AddPanel.List.NoResult>
						{words.noResult}
						<AddPanel.List.ClearSearch>
							{t('add-people-search-clear-action')}
						</AddPanel.List.ClearSearch>
					</AddPanel.List.NoResult>
					<AddPanel.List.Failed>
						{t('add-people-failed')}
						<AddPanel.List.Retry>{t('retry')}</AddPanel.List.Retry>
					</AddPanel.List.Failed>
				</AddPanel.List>
				<AddPanel.Footer
					cancelLabel={t('cancel')}
					addLabel={(count) =>
						count === 0 ? t('add-people-add-none') : words.addLabel(count)
					}
				/>
				<AddPanel.Confirm
					title={words.confirmTitle}
					description={words.confirmDescription}
					backLabel={t('add-people-back')}
					confirmLabel={words.confirmLabel}
					failedMessage={(added) =>
						added === 0
							? t('add-people-save-failed-none')
							: words.failedSome(added)
					}
					leaveTitle={t('add-people-leave-title')}
					leaveDescription={words.leaveDescription}
					stayLabel={t('add-people-stay')}
					leaveLabel={t('add-people-leave')}
				/>
			</AddPanel.Content>
		</AddPanel>
	);
};
