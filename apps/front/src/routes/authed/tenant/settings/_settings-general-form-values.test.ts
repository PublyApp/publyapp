import { describe, expect, test } from 'vitest';
import type { TenantSettingsGeneral } from '~/lib/query/tenant-settings-general';

import {
	toSettingsGeneralFormValues,
	toSettingsGeneralUpdateInput,
} from './_settings-general-form-values';
import type { SettingsGeneralValues } from './_settings-general-schema';

const settings: TenantSettingsGeneral = {
	id: 'tenant-1',
	code: 'acme',
	name: 'Acme Corporation',
	logoUrl: null,
	legalName: null,
	description: null,
	websiteUrl: null,
	billingEmail: null,
	supportEmail: null,
	defaultLocale: null,
	timezone: null,
};

const values: SettingsGeneralValues = {
	name: 'Acme Corporation',
	logoUrl: '  https://cdn.example.test/logo.png  ',
	legalName: '  Acme SA  ',
	description: '   ',
	websiteUrl: '',
	billingEmail: '  billing@acme.test  ',
	supportEmail: '',
	defaultLocale: 'fr',
	timezone: '',
};

describe('toSettingsGeneralFormValues', () => {
	test('maps every nullable setting to an empty form value', () => {
		expect(toSettingsGeneralFormValues(settings)).toEqual({
			name: 'Acme Corporation',
			logoUrl: '',
			legalName: '',
			description: '',
			websiteUrl: '',
			billingEmail: '',
			supportEmail: '',
			defaultLocale: '',
			timezone: '',
		});
	});
});

describe('toSettingsGeneralUpdateInput', () => {
	test('keeps only dirty fields and leaves the rest undefined', () => {
		expect(
			toSettingsGeneralUpdateInput(
				values,
				{ name: true, websiteUrl: true },
				'tenant-1',
			),
		).toEqual({
			tenantId: 'tenant-1',
			name: 'Acme Corporation',
			websiteUrl: null,
		});
	});

	test('trims clearable fields and clears an emptied one', () => {
		expect(
			toSettingsGeneralUpdateInput(
				values,
				{ logoUrl: true, legalName: true, description: true },
				'tenant-1',
			),
		).toEqual({
			tenantId: 'tenant-1',
			logoUrl: 'https://cdn.example.test/logo.png',
			legalName: 'Acme SA',
			description: null,
		});
	});

	test('keeps locale and timezone untrimmed and clears them to null', () => {
		expect(
			toSettingsGeneralUpdateInput(
				values,
				{ defaultLocale: true, timezone: true },
				'tenant-1',
			),
		).toEqual({ tenantId: 'tenant-1', defaultLocale: 'fr', timezone: null });
	});

	test('returns only the tenant id when nothing is dirty', () => {
		expect(toSettingsGeneralUpdateInput(values, {}, 'tenant-1')).toEqual({
			tenantId: 'tenant-1',
		});
	});
});
