import type { ContextInventoryEntry } from './check-context-chunk-isolation.ts';

export const contextChunkIsolationInventory: readonly ContextInventoryEntry[] =
	[
		{
			name: 'AuthBrandContext',
			sourceFile: 'src/lib/auth/auth-brand-context.tsx',
		},
		{
			name: 'DensityContext',
			sourceFile: 'src/components/permissions/permission-matrix-context.tsx',
		},
		{
			name: 'PanelStateContext',
			sourceFile: 'src/lib/navigation/panel-state.tsx',
		},
		{
			name: 'PreviousRowsContext',
			sourceFile: 'src/components/table/use-previous-rows.ts',
		},
		{
			name: 'SessionSurfaceValidationContext',
			sourceFile: 'src/lib/session/session-surface-recovery-context.tsx',
		},
		{
			name: 'StaffUserOverviewContext',
			sourceFile:
				'src/routes/authed/staff/staff-users/$userId/_overview-context.tsx',
		},
		{
			name: 'StaffTenantRoleDetailsContext',
			sourceFile:
				'src/routes/authed/staff/tenants/$tenantId/roles/$roleId/_details-context.tsx',
		},
		{
			name: 'MemberRowActionsContext',
			sourceFile: 'src/routes/authed/tenant/settings/_member-row-actions.tsx',
		},
	];
