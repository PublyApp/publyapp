import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader, setCookie } from '@tanstack/react-start/server';
import { compile, z } from 'zod';
import { negotiateLocale } from '~/lib/i18n/server';
import { parseServerInput } from '~/lib/server/parse-server-input';

import { LOCALE_COOKIE_KEY } from '@org/shared-ts/lib/constants';
import {
	createBackendI18n,
	loadI18nContext,
} from '@org/shared-ts/lib/i18n/backend';
import { I18nNamespaceListSchema } from '@org/shared-ts/lib/i18n/namespaces';
import {
	SUPPORTED_LANGUAGES,
	type SupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';
import duration from '@org/shared-ts/utils/duration.utils';

const resolveLocaleFromRequest = (): SupportedLanguage =>
	negotiateLocale(
		getRequestHeader('cookie'),
		getRequestHeader('accept-language'),
	);

const buildLoadI18nInputSchema = () =>
	compile(
		z.object({
			namespaces: I18nNamespaceListSchema,
		}),
	);

let compiledLoadI18nInput:
	| ReturnType<typeof buildLoadI18nInputSchema>
	| undefined;
const getLoadI18nInputSchema = () =>
	(compiledLoadI18nInput ??= buildLoadI18nInputSchema());

type LoadI18nInput = z.infer<ReturnType<typeof buildLoadI18nInputSchema>>;

export const loadI18nForRequest = createServerFn({ method: 'GET' })
	.validator((data): LoadI18nInput =>
		parseServerInput(getLoadI18nInputSchema(), data),
	)
	.handler(async ({ data }) => {
		const locale = resolveLocaleFromRequest();
		const instance = await createBackendI18n(locale);
		return {
			locale,
			...(await loadI18nContext(instance, locale, data.namespaces)),
		};
	});

const buildSetLocaleInputSchema = () =>
	compile(
		z.object({
			locale: z.enum(SUPPORTED_LANGUAGES),
		}),
	);

let compiledSetLocaleInput:
	| ReturnType<typeof buildSetLocaleInputSchema>
	| undefined;
const getSetLocaleInputSchema = () =>
	(compiledSetLocaleInput ??= buildSetLocaleInputSchema());

type SetLocaleInput = z.infer<ReturnType<typeof buildSetLocaleInputSchema>>;

export const setLocale = createServerFn({ method: 'POST' })
	.validator((data): SetLocaleInput =>
		parseServerInput(getSetLocaleInputSchema(), data),
	)
	.handler(async ({ data }) => {
		setCookie(LOCALE_COOKIE_KEY, data.locale, {
			path: '/',
			maxAge: duration.toSeconds('30d'),
		});
		return { locale: data.locale };
	});
