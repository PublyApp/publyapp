import { IconAlertCircle } from '@tabler/icons-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedDateInput } from '~/components/localized-date-input';
import { LocalizedTimeInput } from '~/components/localized-time-input';
import { Button } from '~/components/ui/button';
import { Label } from '~/components/ui/label';
import { parseLocalizedDate } from '~/lib/dates/localized-date';
import { parseLocalizedTime } from '~/lib/dates/localized-time';

type Draft = { text: string; locale: string };
type Flags = {
	isDateInvalid: boolean;
	isTimeInvalid: boolean;
	isIncomplete: boolean;
};
type Entry = Flags & { locale: string };

const NO_FLAGS: Flags = {
	isDateInvalid: false,
	isTimeInvalid: false,
	isIncomplete: false,
};

/** Tells the caller whether anything is entered in the date or time field. */
const reportEntered = (
	report: ((hasEntry: boolean) => void) | undefined,
	values: ReadonlyArray<string | null | undefined>,
) =>
	report?.(
		values.some(
			(value) => value !== undefined && value !== null && value !== '',
		),
	);

const scheduleMessage = (
	t: (key: string) => string,
	flags: {
		isDateInvalid: boolean;
		isTimeInvalid: boolean;
		isIncomplete: boolean;
	},
): string | null => {
	if (flags.isDateInvalid && flags.isTimeInvalid) {
		return t('posts:schedule-both-invalid');
	}
	if (flags.isDateInvalid) {
		return t('common:invalid-date');
	}
	if (flags.isTimeInvalid) {
		return t('posts:schedule-time-invalid');
	}
	return flags.isIncomplete ? t('posts:schedule-incomplete') : null;
};

const ScheduleFlagMessage = ({
	id,
	message,
}: {
	id: string;
	message: string | null;
}) =>
	message === null ? null : (
		<p id={id} className="publy-field-error" role="alert">
			<IconAlertCircle aria-hidden="true" />
			{message}
		</p>
	);

const SchedulePastMessage = ({ isPast }: { isPast: boolean }) => {
	const { t } = useTranslation(['posts']);

	if (!isPast) {
		return null;
	}

	return (
		<p
			className="text-xs text-[var(--publy-danger)]"
			role="alert"
			data-testid="tenant-posts-schedule-past"
		>
			{t('posts:schedule-past')}
		</p>
	);
};

/** What the two fields hold: the typed text not yet committed wins over the
 * committed value, and is judged by the locale's parsers. */
const readFields = ({
	dateText,
	timeText,
	date,
	time,
	flags,
	locale,
}: {
	dateText: string | null;
	timeText: string | null;
	date: string | undefined;
	time: string | undefined;
	flags: Flags;
	locale: string;
}) => {
	const dateValue =
		dateText === null ? date : parseLocalizedDate(dateText, locale);
	const timeValue = timeText === null ? time : parseLocalizedTime(timeText);
	return {
		dateValue,
		timeValue,
		dateBad: dateText === null ? flags.isDateInvalid : dateValue === undefined,
		timeBad: timeText === null ? flags.isTimeInvalid : timeValue === undefined,
	};
};

/** "Schedule for": one date and time in the viewer's zone, applied to every
 * selected destination (the "same time for all" default). The date follows the
 * UI language (a native date input follows the browser's instead, #2410). */
export const PublishScheduleRow = ({
	disabled,
	label,
	submitLabel,
	onSchedule,
	onEntryChange,
}: {
	disabled: boolean;
	/** Other words for the same fields (moving a date), else « Planifier pour ». */
	label?: string;
	submitLabel?: string;
	onSchedule: (at: Date) => void;
	/** Says whether a date or a time is entered (typed text included). */
	onEntryChange?: (hasEntry: boolean) => void;
}) => {
	const { t, i18n } = useTranslation(['posts', 'common']);
	const [date, setDate] = useState<string | undefined>(undefined);
	const [time, setTime] = useState<string | undefined>(undefined);
	const labelId = useId();
	const errorId = useId();
	const locale = i18n.resolvedLanguage ?? i18n.language;
	// A field refused what was typed (its value is then the previous, stale
	// one), or the entry is incomplete. Pinned to the locale: a language change
	// remounts the fields, which drop their own error, so these go with it.
	const [entry, setEntry] = useState<Entry>({ ...NO_FLAGS, locale });
	if (entry.locale !== locale) {
		// Really reset (not just mask): switching back must not resurrect them.
		setEntry({ ...NO_FLAGS, locale });
	}
	const flags = entry.locale === locale ? entry : { ...NO_FLAGS, locale };
	const { isDateInvalid, isTimeInvalid, isIncomplete } = flags;
	const patch = (change: Partial<Flags>) =>
		setEntry({ ...flags, ...change, locale });
	// Typed text not yet committed. A click that does not blur the field
	// (screen reader, voice control) must still schedule what the field shows,
	// so submit reads these. Pinned to the locale: a locale change remounts the
	// fields and drops their text.
	const dateDraft = useRef<Draft | null>(null);
	const timeDraft = useRef<Draft | null>(null);
	const [isPast, setIsPast] = useState(false);
	const draftText = (draft: Draft | null): string | null =>
		draft !== null && draft.locale === locale ? draft.text : null;

	const reportEntry = (
		nextDate: string | undefined,
		nextTime: string | undefined,
	) =>
		reportEntered(onEntryChange, [
			nextDate,
			nextTime,
			draftText(dateDraft.current),
			draftText(timeDraft.current),
		]);

	const submit = () => {
		const { dateValue, timeValue, dateBad, timeBad } = readFields({
			dateText: draftText(dateDraft.current),
			timeText: draftText(timeDraft.current),
			date,
			time,
			flags,
			locale,
		});
		if (dateBad || timeBad) {
			patch({ isDateInvalid: dateBad, isTimeInvalid: timeBad });
			return;
		}
		if (!dateValue || !timeValue) {
			patch({ isDateInvalid: false, isTimeInvalid: false, isIncomplete: true });
			return;
		}
		patch({ isDateInvalid: false, isTimeInvalid: false, isIncomplete: false });
		const at = new Date(`${dateValue}T${timeValue}`);
		if (Number.isNaN(at.valueOf()) || at.valueOf() <= Date.now()) {
			setIsPast(true);
			return;
		}
		setIsPast(false);
		onSchedule(at);
	};

	const message = scheduleMessage(t, {
		isDateInvalid,
		isTimeInvalid,
		isIncomplete,
	});

	return (
		<div className="space-y-2" data-testid="tenant-posts-schedule-row">
			<Label id={labelId}>{label ?? t('posts:schedule-label')}</Label>
			<div
				role="group"
				aria-labelledby={labelId}
				className="grid grid-cols-2 gap-2"
			>
				<LocalizedDateInput
					locale={locale}
					ariaLabel={t('common:date')}
					errorMessage={t('common:invalid-date')}
					errorId={errorId}
					hideError
					invalid={isDateInvalid}
					testId="tenant-posts-schedule-date"
					value={date}
					onChange={(next) => {
						setDate(next);
						reportEntry(next, time);
						patch({ isDateInvalid: false, isIncomplete: false });
						setIsPast(false);
					}}
					onInvalid={() => {
						patch({ isDateInvalid: true });
						reportEntered(onEntryChange, ['unreadable']);
					}}
					onDraftChange={(text) => {
						dateDraft.current = text === null ? null : { text, locale };
						reportEntry(date, time);
						if (text !== null) {
							patch({ isDateInvalid: false, isIncomplete: false });
						}
					}}
				/>
				<LocalizedTimeInput
					locale={locale}
					ariaLabel={t('posts:schedule-time-label')}
					errorMessage={t('posts:schedule-time-invalid')}
					errorId={errorId}
					hideError
					invalid={isTimeInvalid}
					testId="tenant-posts-schedule-time"
					value={time}
					onChange={(next) => {
						setTime(next);
						reportEntry(date, next);
						patch({ isTimeInvalid: false, isIncomplete: false });
						setIsPast(false);
					}}
					onInvalid={() => {
						patch({ isTimeInvalid: true });
						reportEntered(onEntryChange, ['unreadable']);
					}}
					onDraftChange={(text) => {
						timeDraft.current = text === null ? null : { text, locale };
						reportEntry(date, time);
						if (text !== null) {
							patch({ isTimeInvalid: false, isIncomplete: false });
						}
					}}
				/>
			</div>
			<ScheduleFlagMessage id={errorId} message={message} />
			<Button
				type="button"
				variant="outline"
				className="w-full"
				disabled={disabled}
				data-testid="tenant-posts-schedule-submit"
				onClick={submit}
			>
				{submitLabel ?? t('posts:schedule-submit')}
			</Button>
			<SchedulePastMessage isPast={isPast} />
		</div>
	);
};
