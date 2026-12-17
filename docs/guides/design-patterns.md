# Design patterns in PublyApp

The rules themselves: [`docs/conventions/design-patterns.md`](../conventions/design-patterns.md) and
[`docs/conventions/solid.md`](../conventions/solid.md), verbatim copies generated from the installed
`@radandevist/conventions` package by `pnpm conventions:sync`.
The service/port split behind Adapter, Decorator, Proxy and Facade is
[`docs/guides/ports-and-adapters.md`](ports-and-adapters.md); read it first.
This page only maps the patterns onto PublyApp: what already follows, the known gaps, and the few places
where a sign is present. No problem, no pattern: a row below is a place to look, not a refactor to schedule.

## Already in PublyApp

| Pattern                     | Where (real file / type)                                                                                                                                                         | Note                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Adapter                     | `apps/api/Infrastructure/Messaging/Email/ResendEmailAdapter.cs` (`ResendEmailAdapter : IEmailSender`); `apps/api/Modules/Aggregators/Adapters/Zernio/ZernioAggregatorAdapter.cs` | Resend and Zernio types stay inside the adapter.                                                               |
| Adapter                     | `packages/shared-ts/src/lib/logger/adapters/winston-logger-adapter.ts`, `stdout-json-logger-adapter.ts`                                                                          | One adapter per medium; the `Logger` service filters levels and redacts before the port.                       |
| Strategy                    | `apps/api/Modules/SocialAccounts/Adapters/SocialAdapterRegistry.cs`                                                                                                              | The registry indexes `ISocialPublisher` by network; the network is a key, not a `switch` in the job.           |
| Service layer (Facade role) | `apps/api/Infrastructure/Messaging/Email/EmailService.cs`; `apps/api/Modules/Publishing/Services/SocialPublishService.cs`; `packages/shared-ts/src/lib/analytics/analytics.ts`   | One call owns render + send / consent + mask + send. The service plays the Facade role; do not add one on top. |
| Decorator                   | `apps/api/Lib/Logging/SanitizingLogEventSink.cs`; wiring in `apps/api/Lib/Logging/SanitizingSinkConfigurationExtensions.cs`                                                      | Wraps every durable sink as the process-wide redaction backstop; it is not a template for wrapping ports.      |
| Proxy                       | `apps/api/Infrastructure/Storage/ReparsePointExclusionFileProvider.cs`                                                                                                           | Same `IFileProvider`; hides symlinked entries from the static-file middleware.                                 |
| Template Method             | `apps/api/Modules/Messaging/Jobs/EmailJobHandlerBase.cs`; handlers such as `apps/api/Modules/Invitations/Jobs/TenantInvitationEmailJobHandler.cs`                                | The base owns the transaction and provider contract; subclasses prepare and render.                            |
| Simple Factory (non-GoF)    | `packages/shared-ts/src/lib/logger/index.ts` (`resolveAdapter`); `apps/api/Lib/CursorSortFieldHandlerFactory.cs`                                                                 | A function or static method chooses the concrete type. PublyApp has no GoF Factory Method today.               |
| Chain of Responsibility     | `apps/api/Lib/Filters/SessionAuthFilter.cs`; `apps/api/Lib/Filters/TenantPermissionFilter.cs`                                                                                    | Each filter checks, then calls `next(context)`; a failure returns early.                                       |
| Command                     | the job payload record plus `apps/api/Infrastructure/Jobs/JobDefinition.cs`; `apps/api/Infrastructure/Jobs/IJobHandler.cs`                                                       | The payload is the command; `JobDefinition<TPayload>` is its type descriptor, executed by `JobType`.           |
| Observer                    | `apps/front/src/lib/tab-sync/broadcast-sync.ts`                                                                                                                                  | `postBroadcast` publishes, `useBroadcastSync` subscribes; auth/theme/locale sync.                              |
| Null Object (non-GoF)       | `apps/api/Modules/SocialAccounts/Providers/Bluesky/BlueskySocialAdapter.cs` (`NullLogger<BlueskySocialAdapter>.Instance`)                                                        | The logger fallback sits at construction; call sites never check for null.                                     |

## Known gap

None today. The last one (the publish job calling the publisher port without a service) follows the rule since [#2528](https://github.com/PublyApp/publyapp/issues/2528): the job calls `SocialPublishService`.

## Candidates

Real signs present today. The last column says when the pattern would be worth its cost; until then, leave it.

| Sign today                                                                                         | Where                                                                                                                                                                                              | Fix that would fit                               | Trigger                                                             |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------- |
| Long `if` chain on `PublishContentFailureKind`, and the same kind is mapped again in a second file | `apps/api/Modules/Publishing/Services/PublishValidationService.cs` (`PublishContentFailure._BaseCause`); `apps/api/Modules/Publishing/Lib/PublishContentProblems.cs` (`_KeyFor`)                   | Descriptor/table keyed by kind: cause + key once | A third file maps the same kind, or one new kind edits both chains. |
| `new Publication { ... }` duplicated with slightly different scheduling fields                     | `apps/api/Modules/Publishing/Services/PublicationService.cs`; `apps/api/Modules/Publishing/Services/PublishNowService.cs`                                                                          | Shared creation helper                           | A third construction site, or the defaults start to diverge.        |
| Provider display label is a `switch` here and in a second class                                    | `apps/api/Modules/SocialAccounts/Services/SocialAccountService.cs` (`SocialAccountWire.FormatProviderLabel`); `apps/api/Modules/Publishing/Jobs/PublishPublicationJobHandler.cs` (`_ProviderName`) | Provider descriptor/table keyed by kind          | A fifth provider, or a label change must touch two files.           |
| `if/else` on `InvitationEmailKind` chooses the mail method                                         | `apps/api/Infrastructure/Messaging/Email/InvitationEmailOutboxDispatcher.cs` (`SendOneAsync`)                                                                                                      | Strategy                                         | A third invitation kind; two branches do not justify it.            |
