import type { AddPanelItem } from '@radandevist/radan-ui/add-panel';
import { AddPanel, type AddPanelProps } from '@radandevist/radan-ui/add-panel';
import { IconCheck, IconMinus, IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

const ICONS = {
	add: <IconPlus aria-hidden="true" className="size-4" />,
	remove: <IconMinus aria-hidden="true" className="size-4" />,
	present: <IconCheck aria-hidden="true" className="size-4" />,
};

/** What the server takes per list page and per save. */
export const ADD_ITEMS_LIMIT = 100;

export type AddKind = 'add-people' | 'link-organizations' | 'import-accounts';

export const AddItemsPanel = ({
	kind,
	vars,
	icons = ICONS,
	failure,
	note,
	confirmExtra,
	...panel
}: Omit<AddPanelProps, 'children'> & {
	kind: AddKind;
	vars: Record<string, string>;
	icons?: typeof ICONS;
	/** A failed search: its sentence when the cause is known, and whether trying again can help. */
	failure?: { text?: string; canRetry: boolean };
	/** A sentence under the description, seen before anything is chosen. */
	note?: string;
	/** A sentence added to the confirmation's description when the screen knows of a reason to be careful. */
	confirmExtra?: (items?: readonly AddPanelItem[]) => string | undefined;
}) => {
	const { t } = useTranslation('common');

	return (
		<AddPanel {...panel}>
			<AddPanel.Content>
				<AddPanel.Header closeLabel={t('close')}>
					<AddPanel.Title>{t(`${kind}-title`)}</AddPanel.Title>
					<AddPanel.Description>
						{t(`${kind}-description`, vars)}
					</AddPanel.Description>
					{note ? <AddPanel.Description>{note}</AddPanel.Description> : null}
				</AddPanel.Header>
				<AddPanel.Search
					label={t(`${kind}-search-label`)}
					placeholder={t(`${kind}-search-placeholder`)}
					clearLabel={t('add-people-search-clear')}
				/>
				<AddPanel.Refused
					label={t('add-people-warning')}
					message={(added, refused) =>
						t(`${kind}-partly-refused`, { added, refused })
					}
				/>
				<AddPanel.Chosen
					removeLabel={(item) => t(`${kind}-remove`, { name: item.name })}
					showLabel={t('add-people-show-choices')}
					clearLabel={t('add-people-remove-all')}
					announce={(count) => t(`${kind}-chosen`, { count })}
				/>
				<AddPanel.List
					icons={icons}
					itemLabel={(item) =>
						t(item.present ? `${kind}-row-present` : `${kind}-row`, {
							name: item.name,
							detail: item.detail ?? '',
							...vars,
						})
					}
					caption={(shown, total) =>
						shown >= total
							? t(`${kind}-all`, { count: total })
							: t(`${kind}-caption`, { count: shown, total })
					}
					// An infinite count means « more than a page, number unknown ».
					resultsCaption={(found) =>
						Number.isFinite(found)
							? t(`${kind}-found`, { count: found })
							: t('add-people-found-more', { count: ADD_ITEMS_LIMIT })
					}
					choicesCaption={t('add-people-my-choices')}
					chooseAllLabel={t('add-people-choose-all')}
					backLabel={t('add-people-back-to-list')}
					moreHint={(rest) =>
						Number.isFinite(rest)
							? t(`${kind}-more`, { count: rest })
							: t('add-people-more-unknown')
					}
					loadingLabel={t(`${kind}-loading`)}
				>
					<AddPanel.List.Empty>{t(`${kind}-empty`, vars)}</AddPanel.List.Empty>
					<AddPanel.List.NoResult>
						{t(`${kind}-no-result`)}
						<AddPanel.List.ClearSearch>
							{t('add-people-search-clear-action')}
						</AddPanel.List.ClearSearch>
					</AddPanel.List.NoResult>
					<AddPanel.List.Failed>
						{failure?.text ?? t('add-people-failed')}
						{(failure?.canRetry ?? true) ? (
							<AddPanel.List.Retry>{t('retry')}</AddPanel.List.Retry>
						) : null}
					</AddPanel.List.Failed>
				</AddPanel.List>
				<AddPanel.Footer
					cancelLabel={t('cancel')}
					addLabel={(count) =>
						count === 0 ? t(`${kind}-add-none`) : t(`${kind}-add`, { count })
					}
				/>
				<AddPanel.Confirm
					title={(count) => t(`${kind}-confirm-title`, { count, ...vars })}
					// radan-ui 0.34.0 gives the chosen items as a second argument; until then only the count comes.
					description={(count, items?: readonly AddPanelItem[]) =>
						[
							t(`${kind}-confirm-description`, { count, ...vars }),
							confirmExtra?.(items),
						]
							.filter(Boolean)
							.join(' ')
					}
					backLabel={t('add-people-back')}
					confirmLabel={(count) => t(`${kind}-add`, { count })}
					failedMessage={(added) =>
						added === 0
							? t('add-people-save-failed-none')
							: t(`${kind}-save-failed-some`, { count: added })
					}
					leaveTitle={t('add-people-leave-title')}
					leaveDescription={(count) =>
						t(`${kind}-leave-description`, { count })
					}
					stayLabel={t('add-people-stay')}
					leaveLabel={t('add-people-leave')}
				/>
			</AddPanel.Content>
		</AddPanel>
	);
};
