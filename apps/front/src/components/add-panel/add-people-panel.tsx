import { AddPanel, type AddPanelProps } from '@radandevist/radan-ui/add-panel';
import {
	IconUserCheck,
	IconUserMinus,
	IconUserPlus,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

/** What the server takes per list page and per save. */
export const ADD_PEOPLE_LIMIT = 100;

const ICONS = {
	add: <IconUserPlus aria-hidden="true" className="size-4" />,
	remove: <IconUserMinus aria-hidden="true" className="size-4" />,
	present: <IconUserCheck aria-hidden="true" className="size-4" />,
};

export const AddPeoplePanel = ({
	roleName,
	...panel
}: Omit<AddPanelProps, 'children'> & { roleName: string }) => {
	const { t } = useTranslation('common');

	return (
		<AddPanel {...panel}>
			<AddPanel.Content>
				<AddPanel.Header closeLabel={t('close')}>
					<AddPanel.Title>{t('add-people-title')}</AddPanel.Title>
					<AddPanel.Description>
						{t('add-people-description', { role: roleName })}
					</AddPanel.Description>
				</AddPanel.Header>
				<AddPanel.Search
					label={t('add-people-search-label')}
					placeholder={t('add-people-search-placeholder')}
					clearLabel={t('add-people-search-clear')}
				/>
				<AddPanel.Refused
					label={t('add-people-warning')}
					message={(added, refused) =>
						t('add-people-partly-refused', { added, refused })
					}
				/>
				<AddPanel.Chosen
					removeLabel={(item) => t('add-people-remove', { name: item.name })}
					showLabel={t('add-people-show-choices')}
					clearLabel={t('add-people-remove-all')}
					announce={(count) => t('add-people-chosen', { count })}
				/>
				<AddPanel.List
					icons={ICONS}
					itemLabel={(item) =>
						t(item.present ? 'add-people-row-present' : 'add-people-row', {
							name: item.name,
							detail: item.detail ?? '',
							role: roleName,
						})
					}
					caption={(shown, total) =>
						shown >= total
							? t('add-people-all', { count: total })
							: t('add-people-caption', { count: shown, total })
					}
					// An infinite count means « more than a page, number unknown ».
					resultsCaption={(found) =>
						Number.isFinite(found)
							? t('add-people-found', { count: found })
							: t('add-people-found-more', { count: ADD_PEOPLE_LIMIT })
					}
					choicesCaption={t('add-people-my-choices')}
					chooseAllLabel={t('add-people-choose-all')}
					backLabel={t('add-people-back-to-list')}
					moreHint={(rest) =>
						Number.isFinite(rest)
							? t('add-people-more', { count: rest })
							: t('add-people-more-unknown')
					}
					loadingLabel={t('add-people-loading')}
				>
					<AddPanel.List.Empty>{t('add-people-empty')}</AddPanel.List.Empty>
					<AddPanel.List.NoResult>
						{t('add-people-no-result')}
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
						count === 0
							? t('add-people-add-none')
							: t('add-people-add', { count })
					}
				/>
				<AddPanel.Confirm
					title={(count) =>
						t('add-people-confirm-title', { count, role: roleName })
					}
					description={(count) =>
						t('add-people-confirm-description', { count })
					}
					backLabel={t('add-people-back')}
					confirmLabel={(count) => t('add-people-confirm', { count })}
					failedMessage={(added) =>
						added === 0
							? t('add-people-save-failed-none')
							: t('add-people-save-failed-some', { count: added })
					}
					leaveTitle={t('add-people-leave-title')}
					leaveDescription={(count) =>
						t('add-people-leave-description', { count })
					}
					stayLabel={t('add-people-stay')}
					leaveLabel={t('add-people-leave')}
				/>
			</AddPanel.Content>
		</AddPanel>
	);
};
