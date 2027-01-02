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

export const SchedulePastMessage = ({ isPast }: { isPast: boolean }) => {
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

type EntryInit = { date: string; time: string };

type Fields = {
	dateText: string | null;
	timeText: string | null;
	date: string | undefined;
	time: string | undefined;
};

type Resolved = { at: Date | null; change: Partial<Flags>; isPast: boolean };

/** What the fields make, judged by the locale's parsers: the typed text not
 * yet committed wins over the committed value. `at` is the instant when it is
 * complete, readable and in the future; else `change` says what is wrong. */
const resolveEntry = (
	{ dateText, timeText, date, time }: Fields,
	flags: Flags,
	locale: string,
): Resolved => {
	const dateValue =
		dateText === null ? date : parseLocalizedDate(dateText, locale);
	const timeValue = timeText === null ? time : parseLocalizedTime(timeText);
	const dateBad =
		dateText === null ? flags.isDateInvalid : dateValue === undefined;
	const timeBad =
		timeText === null ? flags.isTimeInvalid : timeValue === undefined;
	const change = {
		isDateInvalid: dateBad,
		isTimeInvalid: timeBad,
		isIncomplete: false,
	};
	if (dateBad || timeBad) {
		return { at: null, change, isPast: false };
	}
	if (!dateValue || !timeValue) {
		return {
			at: null,
			change: { ...change, isIncomplete: true },
			isPast: false,
		};
	}
	const at = new Date(`${dateValue}T${timeValue}`);
	const isPast = Number.isNaN(at.valueOf()) || at.valueOf() <= Date.now();
	return { at: isPast ? null : at, change, isPast };
};

/** Whether the fields differ from what they started with. Without a starting
 * value an empty text is nothing; with one, it is a change. */
const differs = (
	{ dateText, timeText, date, time }: Fields,
	initial: EntryInit | undefined,
): boolean => {
	const isTyped = (text: string | null) =>
		text !== null && (initial !== undefined || text !== '');
	return (
		(date ?? '') !== (initial?.date ?? '') ||
		(time ?? '') !== (initial?.time ?? '') ||
		isTyped(dateText) ||
		isTyped(timeText)
	);
};

const sameEntry = (
	a: { date?: string; time?: string } | undefined,
	b: { date?: string; time?: string } | undefined,
) => (a?.date ?? '') === (b?.date ?? '') && (a?.time ?? '') === (b?.time ?? '');

/** The fields follow their starting value while nothing is typed: a value that
 * arrives late (the accounts were still loading) or changes (the date moved
 * elsewhere) fills them. Once something is typed it is never replaced. */
const useFollowStart = (
	initial: EntryInit | undefined,
	current: { date?: string; time?: string },
	isTyping: { date: boolean; time: boolean },
	apply: { date: (next?: string) => void; time: (next?: string) => void },
) => {
	const [seen, setSeen] = useState(initial);
	if (!sameEntry(seen, initial)) {
		setSeen(initial);
		// Each field on its own: a typed time keeps its place, the date still follows.
		if (!isTyping.date && (seen?.date ?? '') === (current.date ?? '')) {
			apply.date(initial?.date);
		}
		if (!isTyping.time && (seen?.time ?? '') === (current.time ?? '')) {
			apply.time(initial?.time);
		}
	}
};

/** The state of the two fields (date, time): what is typed, what is wrong, and
 * the instant they make. The fields and the button that sends are separate
 * pieces, so each form puts its own button where it belongs. `initial` fills
 * the fields; an entry is then "changed" only when it differs from it. */
export const useScheduleEntry = ({
	initial,
	onEntryChange,
	onEdit,
}: {
	initial?: EntryInit;
	/** Says whether the entry differs from what the fields started with. */
	onEntryChange?: (hasEntry: boolean) => void;
	/** Called on every edit by the person (not when the fields are reset or removed). */
	onEdit?: () => void;
}) => {
	const { t, i18n } = useTranslation(['posts', 'common']);
	const [date, setDate] = useState<string | undefined>(initial?.date);
	const [time, setTime] = useState<string | undefined>(initial?.time);
	const [drafting, setDrafting] = useState({ date: false, time: false });
	useFollowStart(initial, { date, time }, drafting, {
		date: setDate,
		time: setTime,
	});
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
	const patch = (change: Partial<Flags>) =>
		setEntry({ ...flags, ...change, locale });
	// Typed text not yet committed. A click that does not blur the field
	// (screen reader, voice control) must still send what the field shows,
	// so `read` uses these. Pinned to the locale: a locale change remounts the
	// fields and drops their text.
	const dateDraft = useRef<Draft | null>(null);
	const timeDraft = useRef<Draft | null>(null);
	const [isPast, setIsPast] = useState(false);
	const draftText = (draft: Draft | null): string | null =>
		draft !== null && draft.locale === locale ? draft.text : null;
	const fieldsOf = (
		nextDate: string | undefined,
		nextTime: string | undefined,
	): Fields => ({
		dateText: draftText(dateDraft.current),
		timeText: draftText(timeDraft.current),
		date: nextDate,
		time: nextTime,
	});
	const reportEntry = (
		nextDate: string | undefined,
		nextTime: string | undefined,
	) => onEntryChange?.(differs(fieldsOf(nextDate, nextTime), initial));

	/** The instant typed, or null when a field is wrong, incomplete or past
	 * (the fields then say why). */
	const read = (): Date | null => {
		const result = resolveEntry(fieldsOf(date, time), flags, locale);
		patch(result.change);
		setIsPast(result.isPast);
		return result.at;
	};

	const dateProps = {
		locale,
		ariaLabel: t('common:date'),
		errorMessage: t('common:invalid-date'),
		errorId,
		hideError: true as const,
		invalid: flags.isDateInvalid,
		testId: 'tenant-posts-schedule-date',
		value: date,
		onChange: (next: string | undefined) => {
			onEdit?.();
			setDate(next);
			reportEntry(next, time);
			patch({ isDateInvalid: false, isIncomplete: false });
			setIsPast(false);
		},
		onInvalid: () => {
			patch({ isDateInvalid: true });
			onEntryChange?.(true);
		},
		onDraftChange: (text: string | null) => {
			dateDraft.current = text === null ? null : { text, locale };
			setDrafting((current) => ({ ...current, date: text !== null }));
			reportEntry(date, time);
			if (text !== null) {
				onEdit?.();
				patch({ isDateInvalid: false, isIncomplete: false });
			}
		},
	};
	const timeProps = {
		locale,
		ariaLabel: t('posts:schedule-time-label'),
		errorMessage: t('posts:schedule-time-invalid'),
		errorId,
		hideError: true as const,
		invalid: flags.isTimeInvalid,
		testId: 'tenant-posts-schedule-time',
		value: time,
		onChange: (next: string | undefined) => {
			onEdit?.();
			setTime(next);
			reportEntry(date, next);
			patch({ isTimeInvalid: false, isIncomplete: false });
			setIsPast(false);
		},
		onInvalid: () => {
			patch({ isTimeInvalid: true });
			onEntryChange?.(true);
		},
		onDraftChange: (text: string | null) => {
			timeDraft.current = text === null ? null : { text, locale };
			setDrafting((current) => ({ ...current, time: text !== null }));
			reportEntry(date, time);
			if (text !== null) {
				onEdit?.();
				patch({ isTimeInvalid: false, isIncomplete: false });
			}
		},
	};

	return {
		read,
		fields: {
			dateProps,
			timeProps,
			errorId,
			message: scheduleMessage(t, flags),
			isPast,
		},
	};
};

type ScheduleFieldsModel = ReturnType<typeof useScheduleEntry>['fields'];

/** The date and time fields with their errors; the words are the caller's. */
export const ScheduleFields = ({
	label,
	model,
}: {
	label: string;
	model: ScheduleFieldsModel;
}) => {
	const labelId = useId();
	return (
		<>
			<Label id={labelId}>{label}</Label>
			<div
				role="group"
				aria-labelledby={labelId}
				className="grid grid-cols-2 gap-2"
			>
				<LocalizedDateInput {...model.dateProps} />
				<LocalizedTimeInput {...model.timeProps} />
			</div>
			<ScheduleFlagMessage id={model.errorId} message={model.message} />
		</>
	);
};

/** "Schedule for": one date and time in the viewer's zone, applied to every
 * selected destination (the "same time for all" default). The date follows the
 * UI language (a native date input follows the browser's instead, #2410). */
export const PublishScheduleRow = ({
	disabled,
	onSchedule,
	onEntryChange,
}: {
	disabled: boolean;
	onSchedule: (at: Date) => void;
	/** Says whether a date or a time is entered (typed text included). */
	onEntryChange?: (hasEntry: boolean) => void;
}) => {
	const { t } = useTranslation('posts');
	const { read, fields } = useScheduleEntry({ onEntryChange });

	return (
		<div className="space-y-2" data-testid="tenant-posts-schedule-row">
			<ScheduleFields label={t('schedule-label')} model={fields} />
			<Button
				type="button"
				variant="outline"
				className="w-full"
				disabled={disabled}
				data-testid="tenant-posts-schedule-submit"
				onClick={() => {
					const at = read();
					if (at) {
						onSchedule(at);
					}
				}}
			>
				{t('schedule-submit')}
			</Button>
			<SchedulePastMessage isPast={fields.isPast} />
		</div>
	);
};
