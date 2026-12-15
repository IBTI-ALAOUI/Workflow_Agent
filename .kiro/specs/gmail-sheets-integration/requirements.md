# Requirements Document

## Introduction

This feature extends the existing workflow automation platform with two new integration points: a **Gmail trigger** that detects new emails via the Gmail API using OAuth 2.0, and a **Google Sheets action agent** that appends rows to a Google Sheet via the Google Sheets API, also using OAuth 2.0. Together with the existing LLM agent, these building blocks enable a complete automation pattern: detect a new Gmail email → analyze it with an LLM → append the report to a Google Sheet.

The implementation adds a `google_oauth` credential type, a `GoogleConnection` Prisma model for storing encrypted OAuth tokens, new OAuth routes on the backend, a new `gmail` trigger type in the scheduler, a new `google_sheets` agent type in the executor, and the corresponding UI forms and catalogue entries. All existing workflows, trigger types, and agent types remain fully backward-compatible.

---

## Glossary

- **System**: The workflow automation platform (backend + engine + frontend).
- **Backend**: The Fastify REST API service.
- **Engine**: The TypeScript execution engine that polls triggers and runs workflow steps.
- **Frontend**: The React + Vite + React Flow web application.
- **Gmail_Trigger**: The new trigger type `gmail` that polls the Gmail API for new messages.
- **GoogleSheets_Agent**: The new agent type `google_sheets` that appends rows to a Google Sheet.
- **GoogleConnection**: The Prisma model that stores an OAuth 2.0 token set (access token, refresh token, expiry) encrypted with AES-256, scoped to a user and a Google account email.
- **OAuth_Flow**: The OAuth 2.0 authorization code flow executed between the user's browser, the Backend, and Google's authorization server.
- **Cursor**: A Gmail `historyId` string stored on a `Trigger` row and advanced after each polling cycle to avoid reprocessing already-seen messages.
- **ProcessedEvent**: The existing Prisma model (trigger_id, external_id) that enforces idempotent message processing.
- **EncryptionKey**: The `ENCRYPTION_KEY` environment variable used to AES-256-GCM encrypt all secrets at rest.
- **User**: An authenticated platform user identified by a JWT.
- **Credential**: The existing Prisma model for stored secrets (type `google_oauth` for this feature).
- **Run**: An instance of a workflow execution created when a trigger fires.
- **RunStep**: A record of a single agent's execution within a Run.

---

## Requirements

### Requirement 1: Google OAuth 2.0 Connection Management

**User Story:** As a user, I want to connect my Google account to the platform via OAuth 2.0, so that the platform can access Gmail and Google Sheets on my behalf without my password being stored.

#### Acceptance Criteria

1. WHEN a user sends a GET request to `/api/oauth/google/start`, THE Backend SHALL redirect the user's browser to Google's OAuth 2.0 authorization URL with the scopes `https://www.googleapis.com/auth/gmail.readonly` and `https://www.googleapis.com/auth/spreadsheets`, a `state` parameter containing the user's JWT, and `access_type=offline` with `prompt=consent` to ensure a refresh token is always issued.
2. WHEN Google redirects to `/api/oauth/google/callback` with a valid `code` parameter, THE Backend SHALL exchange the code for an access token and refresh token using Google's token endpoint, encrypt the token set with AES-256-GCM using the `EncryptionKey`, persist a `GoogleConnection` record containing the encrypted tokens, the Google account email, the token expiry timestamp, and the user's ID, and return a success response.
3. IF the `state` parameter in the callback is missing or does not decode to a valid user JWT, THEN THE Backend SHALL return HTTP 400 with error code `INVALID_STATE`.
4. IF Google returns an error in the callback (e.g., the user denies access), THEN THE Backend SHALL return HTTP 400 with error code `OAUTH_DENIED` and the error detail.
5. WHEN a user sends a GET request to `/api/oauth/google/connections`, THE Backend SHALL return the list of the user's `GoogleConnection` records with fields `id`, `google_email`, `scopes`, `created_at`, and `expires_at`, but SHALL NOT include access tokens, refresh tokens, or any encrypted data.
6. WHEN a user sends a DELETE request to `/api/oauth/google/connections/:id`, THE Backend SHALL delete the `GoogleConnection` record if it belongs to the requesting user and return HTTP 204.
7. IF a DELETE is requested for a `GoogleConnection` that does not belong to the requesting user, THEN THE Backend SHALL return HTTP 404.
8. THE Backend SHALL store the `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` exclusively from environment variables and SHALL NOT log them or expose them to the Frontend.

---

### Requirement 2: Google OAuth Token Refresh

**User Story:** As a platform operator, I want OAuth access tokens to be refreshed automatically before they expire, so that workflows continue running without manual re-authorization.

#### Acceptance Criteria

1. WHEN the Engine or Backend needs to call a Google API on behalf of a user and the stored access token's expiry is within 60 seconds of the current time, THE System SHALL use the stored refresh token to request a new access token from Google's token endpoint, update the `GoogleConnection` record with the new access token and expiry, and proceed with the API call using the new token.
2. IF a token refresh request to Google fails with an error indicating the refresh token has been revoked or is invalid, THEN THE Engine SHALL log an error with level `error` containing the `workflow_id`, the `GoogleConnection` id, and the message `"Google OAuth refresh token invalid or revoked"`, and SHALL mark the current Run step as `failed` with a descriptive error message.
3. THE System SHALL encrypt the updated access token using AES-256-GCM before persisting it and SHALL NOT log raw token values.

---

### Requirement 3: Gmail Trigger

**User Story:** As a user, I want to add a Gmail trigger to my workflow, so that the workflow fires automatically whenever a new email matching my filters arrives in my Gmail inbox.

#### Acceptance Criteria

1. THE System SHALL add `gmail` as a valid value of the `TriggerType` enum in the Prisma schema and in the shared `TriggerType` TypeScript type.
2. WHEN the Scheduler processes a `gmail` trigger, THE Engine SHALL call the Gmail API `users.history.list` endpoint with the trigger's stored `historyId` cursor to retrieve only messages added since the last poll.
3. WHEN the Gmail API returns new messages, THE Engine SHALL call `users.messages.get` for each message to retrieve the full message headers (`From`, `Subject`, `Date`) and the message body (plain text preferred, HTML fallback), and SHALL fire a separate `Run` for each new message with a `trigger_payload` containing `type: "gmail"`, `message_id`, `from`, `subject`, `date`, and `snippet`.
4. WHEN a poll cycle completes, THE Engine SHALL update the trigger's `cursor` field with the latest `historyId` returned by the Gmail API.
5. WHEN a `gmail` trigger is polled for the first time (cursor is null), THE Engine SHALL call `users.history.list` without a `historyId` to establish the initial cursor, store the returned `historyId`, and SHALL NOT fire any runs for emails already in the inbox.
6. IF a gmail trigger config specifies a `filter_from` value, THE Engine SHALL only fire runs for messages whose `From` header contains the `filter_from` string (case-insensitive match).
7. IF a gmail trigger config specifies a `filter_subject` value, THE Engine SHALL only fire runs for messages whose `Subject` header contains the `filter_subject` string (case-insensitive match).
8. THE Engine SHALL use the `ProcessedEvent` table to deduplicate messages: for each message, THE Engine SHALL attempt to insert a `ProcessedEvent` row with `external_id` equal to the Gmail `message_id`, and SHALL skip firing a run if a unique constraint violation is raised.
9. IF the Gmail API returns an HTTP 401 or 403 error, THEN THE Engine SHALL log an error with the workflow_id and message `"Gmail API authentication error — re-authorization required"` and SHALL NOT crash the Scheduler.
10. IF the Gmail API returns a rate limit error (HTTP 429), THEN THE Engine SHALL log a warning and SHALL skip the current poll cycle without advancing the cursor.
11. THE gmail trigger config SHALL accept an optional `poll_interval_seconds` (minimum 30 seconds) and SHALL default to 60 seconds.
12. THE Gmail_Trigger SHALL require a `GoogleConnection` id (stored as `credential_id` on the `Trigger` row) and SHALL fail validation if no `GoogleConnection` id is provided.

---

### Requirement 4: Google Sheets Action Agent

**User Story:** As a user, I want to add a Google Sheets agent to my workflow, so that the output of a previous step (e.g., an LLM report) is automatically appended as a new row to a designated Google Sheet.

#### Acceptance Criteria

1. THE System SHALL add `google_sheets` as a valid value of the `AgentType` enum in the Prisma schema and in the shared `AgentType` TypeScript type.
2. WHEN the Executor runs a `google_sheets` agent, THE Engine SHALL call the Google Sheets API `spreadsheets.values.append` method with `valueInputOption: "USER_ENTERED"` and `insertDataOption: "INSERT_ROWS"` to append a new row to the spreadsheet.
3. THE google_sheets agent config SHALL require `spreadsheet_id` (the Google Spreadsheet ID extracted from the sheet URL) and `sheet_name` (the tab name, defaulting to `"Sheet1"`).
4. THE google_sheets agent config SHALL accept a `row_template` field: a JSON array of strings where each string may contain `{{variable}}` placeholders resolved from the current step input using the same template interpolation logic used by the existing agents.
5. IF `row_template` is not provided, THEN THE Engine SHALL serialize the entire input object as a single JSON string cell in column A.
6. WHEN the append succeeds, THE Engine SHALL return an output object containing `spreadsheet_id`, `sheet_name`, `updated_range` (as returned by the Google Sheets API), and `appended_values` (the resolved row array).
7. IF the Google Sheets API returns an HTTP 404, THEN THE Engine SHALL throw an error with the message `"Spreadsheet not found: {spreadsheet_id}"`.
8. IF the Google Sheets API returns an HTTP 403, THEN THE Engine SHALL throw an error with the message `"Permission denied on spreadsheet: {spreadsheet_id} — ensure the Google account has edit access"`.
9. THE google_sheets agent SHALL require a `GoogleConnection` id (stored as `credential_id` on the `Agent` row) and SHALL fail execution with an error `"GoogleConnection credential missing"` if none is provided.

---

### Requirement 5: Shared Types and Schema Updates

**User Story:** As a developer, I want all shared types, Zod schemas, and Prisma enums to be updated consistently, so that the Frontend, Backend, and Engine all agree on the new types without breaking existing functionality.

#### Acceptance Criteria

1. THE System SHALL add `"gmail"` to the `TriggerType` union in `shared/src/types.ts` and to the `z.enum` in `CreateTriggerSchema`, `UpdateTriggerSchema`, and `SaveGraphSchema` in `shared/src/schemas.ts`.
2. THE System SHALL add `"google_sheets"` to the `AgentType` union in `shared/src/types.ts` and to the `z.enum` in `CreateAgentSchema`, `UpdateAgentSchema`, and `SaveGraphSchema`.
3. THE System SHALL add `"google_oauth"` to the `CredentialType` union in `shared/src/types.ts` and to the `z.enum` in `CreateCredentialSchema`.
4. THE System SHALL add a `GmailTriggerConfigSchema` Zod schema in `shared/src/schemas.ts` with fields: `filter_from` (optional string), `filter_subject` (optional string), and `label_ids` (optional array of strings defaulting to `["INBOX"]`).
5. THE System SHALL add a `GoogleSheetsAgentConfigSchema` Zod schema in `shared/src/schemas.ts` with fields: `spreadsheet_id` (required non-empty string), `sheet_name` (string defaulting to `"Sheet1"`), and `row_template` (optional array of strings).
6. FOR ALL valid `CreateTriggerInput` objects, parsing and re-serializing with `CreateTriggerSchema` SHALL produce an equivalent object (round-trip property).
7. FOR ALL valid `CreateAgentInput` objects, parsing and re-serializing with `CreateAgentSchema` SHALL produce an equivalent object (round-trip property).

---

### Requirement 6: Prisma Schema and Database Migration

**User Story:** As a platform operator, I want the database to have the `GoogleConnection` model and the updated enums so that OAuth tokens are stored securely and trigger/agent rows can reference them.

#### Acceptance Criteria

1. THE System SHALL add a `GoogleConnection` Prisma model with fields: `id` (UUID primary key), `user_id` (foreign key to `User`, cascade delete), `google_email` (string), `scopes` (string), `encrypted_tokens` (string — AES-256 encrypted JSON containing `access_token`, `refresh_token`, `expiry_date`), `expires_at` (DateTime), `created_at` (DateTime, default now), `updated_at` (DateTime, updatedAt).
2. THE System SHALL add `gmail` to the `TriggerType` enum and `google_sheets` to the `AgentType` enum in `schema.prisma`.
3. THE System SHALL add `google_oauth` to the `CredentialType` enum in `schema.prisma` for backward-compatibility reference (even though `GoogleConnection` is the primary OAuth storage model).
4. THE `GoogleConnection` model SHALL enforce a unique constraint on `(user_id, google_email)` so that only one active connection per Google account per user is maintained.
5. WHEN a `User` record is deleted, THE System SHALL cascade-delete all associated `GoogleConnection` records.

---

### Requirement 7: Backend OAuth Routes

**User Story:** As a developer, I want clean, well-secured OAuth routes on the backend, so that the OAuth flow is handled server-side and tokens never pass through the frontend.

#### Acceptance Criteria

1. THE Backend SHALL register the route `/api/oauth/google/start` (GET, requires JWT authentication) that builds and returns a Google OAuth authorization URL as a JSON response with field `url`.
2. THE Backend SHALL register the route `/api/oauth/google/callback` (GET, public — no JWT required on the route itself, JWT carried in the `state` parameter) that handles the OAuth code exchange and persists the `GoogleConnection`.
3. THE Backend SHALL register the route `/api/oauth/google/connections` (GET, requires JWT authentication) that returns the authenticated user's `GoogleConnection` list.
4. THE Backend SHALL register the route `/api/oauth/google/connections/:id` (DELETE, requires JWT authentication) that deletes a `GoogleConnection` belonging to the authenticated user.
5. THE Backend SHALL validate the `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` environment variables at startup and SHALL log a warning (not crash) if they are absent.
6. WHEN building the OAuth URL, THE Backend SHALL set the `redirect_uri` to the value of the `GOOGLE_REDIRECT_URI` environment variable.

---

### Requirement 8: Engine Scheduler — Gmail Polling Integration

**User Story:** As a platform operator, I want the engine scheduler to poll Gmail triggers using the same interval-based mechanism as existing IMAP and Telegram triggers, so that new emails are detected reliably without duplicates.

#### Acceptance Criteria

1. WHEN the Scheduler calls `scheduleTrigger` with a trigger of type `gmail`, THE Scheduler SHALL register the trigger with `scheduleWithInterval`, using the same polling loop mechanism as `email_imap` and `telegram` triggers.
2. WHEN `checkTrigger` is called for a `gmail` trigger, THE Engine SHALL call a dedicated `checkGmail` method that loads the `GoogleConnection` by the trigger's `credential_id`, decrypts the tokens, refreshes the access token if needed, and calls the Gmail API.
3. THE Engine SHALL use `googleapis` npm package (or raw HTTPS fetch) to call the Gmail API; mocked in unit tests, real in execution.
4. THE Engine SHALL pass the `historyId` from the trigger's `cursor` field as the `startHistoryId` parameter in `users.history.list` calls.
5. WHEN the Gmail API call fails due to a network error, THE Engine SHALL log the error and return without crashing, matching the error-handling pattern of `checkImap` and `checkTelegram`.

---

### Requirement 9: Frontend — Gmail Trigger Form

**User Story:** As a user, I want to configure a Gmail trigger from the visual workflow editor, so that I can specify my Google account connection, email filters, and polling interval without writing code.

#### Acceptance Criteria

1. THE Frontend SHALL add a `gmail` entry to the `TRIGGER_CATALOGUE` array in `AddNodeMenu.tsx` with label `"Gmail"`, a suitable icon, and description `"Déclenche le workflow à chaque nouvel email Gmail"`.
2. WHEN `selectedType === "gmail"` is rendered in the `TriggerForm` component, THE Frontend SHALL display: a selector for `GoogleConnection` (loaded from `/api/oauth/google/connections`), an optional text input for `filter_from`, an optional text input for `filter_subject`, and a number input for `poll_interval_seconds` (min 30, default 60).
3. IF the user has no `GoogleConnection` records, THE Frontend SHALL display a message `"Aucune connexion Google — connectez votre compte depuis la page Connexions Google"` with a link or button that opens the OAuth flow (`/api/oauth/google/start`).
4. THE Frontend SHALL send the selected `GoogleConnection` id as the `credential_id` field when creating the gmail trigger.

---

### Requirement 10: Frontend — Google Sheets Agent Form

**User Story:** As a user, I want to configure a Google Sheets agent from the visual workflow editor, so that I can specify which spreadsheet and tab to write to and define the row structure.

#### Acceptance Criteria

1. THE Frontend SHALL add a `google_sheets` entry to the `AGENT_CATALOGUE` array in `AddNodeMenu.tsx` with label `"Google Sheets"`, a suitable icon, and description `"Ajoute une ligne dans un Google Sheet"`.
2. WHEN `selectedType === "google_sheets"` is rendered in the `AgentForm` component, THE Frontend SHALL display: a selector for `GoogleConnection` (loaded from `/api/oauth/google/connections`), a text input for `config.spreadsheet_id`, a text input for `config.sheet_name` (default `"Sheet1"`), and a textarea for `config.row_template` accepting a JSON array of strings.
3. THE Frontend SHALL display a helper text explaining the `row_template` format: `'Ex : ["{{from}}", "{{subject}}", "{{text}}"]'`.
4. THE Frontend SHALL send the selected `GoogleConnection` id as the `credential_id` field when creating the google_sheets agent.

---

### Requirement 11: Frontend — Google Connections Page

**User Story:** As a user, I want a dedicated page to manage my Google account connections, so that I can add and remove connected Google accounts independently of workflow editing.

#### Acceptance Criteria

1. THE Frontend SHALL add a new route `/connections` in `App.tsx` pointing to a new `ConnectionsPage` component.
2. THE ConnectionsPage SHALL display the list of `GoogleConnection` records fetched from `/api/oauth/google/connections` with columns: Google account email, scopes, and creation date.
3. THE ConnectionsPage SHALL provide a button labeled `"Connecter un compte Google"` that navigates to or opens the OAuth flow at `/api/oauth/google/start`.
4. THE ConnectionsPage SHALL provide a delete button per connection that calls DELETE `/api/oauth/google/connections/:id` after confirmation.
5. THE Frontend Layout navigation SHALL include a link to `/connections` labeled `"Connexions Google"`.

---

### Requirement 12: Configuration and Infrastructure Updates

**User Story:** As a developer or operator, I want all environment variables, Docker Compose service definitions, and the README to be updated so that setting up the Google OAuth integration is straightforward.

#### Acceptance Criteria

1. THE System SHALL add the following variables to `.env.example`: `GOOGLE_CLIENT_ID=""`, `GOOGLE_CLIENT_SECRET=""`, and `GOOGLE_REDIRECT_URI="http://localhost:3001/api/oauth/google/callback"`.
2. THE `docker-compose.yml` backend service SHALL include `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` in its `environment` block.
3. THE `README.md` SHALL include a section titled `"Google OAuth Setup"` that documents how to create a Google Cloud project, enable the Gmail API and Google Sheets API, configure OAuth credentials, set the `GOOGLE_REDIRECT_URI`, and add the required environment variables.
4. THE engine `docker-compose.yml` service SHALL include `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in its environment block for token refresh calls (the engine must also be able to exchange refresh tokens).

---

### Requirement 13: Tests

**User Story:** As a developer, I want automated tests for the new schemas, OAuth token handling logic, and agent/trigger behaviors (with mocked Google API responses), so that regressions are caught without real Google API calls in CI.

#### Acceptance Criteria

1. THE System SHALL include a test file `engine/src/__tests__/gmail.test.ts` that tests: the `historyId` cursor advancement logic, the deduplication logic (same `message_id` is not processed twice), and filter application (`filter_from`, `filter_subject`) using mocked Gmail API responses.
2. THE System SHALL include a test file `engine/src/__tests__/google_sheets.test.ts` that tests: the `row_template` interpolation for various input shapes, the fallback serialization when `row_template` is absent, and error handling for 404 and 403 API responses.
3. THE System SHALL include a test file `backend/src/__tests__/oauth.test.ts` that tests: the `INVALID_STATE` error path, the `OAUTH_DENIED` error path, and the token storage structure (encrypted_tokens field is a non-empty string, not the raw token).
4. THE System SHALL include a test file `shared/src/__tests__/schemas.test.ts` (or extend the existing test suite) that verifies the round-trip property for `CreateTriggerSchema` with type `gmail` and `CreateAgentSchema` with type `google_sheets`.
5. FOR ALL valid gmail trigger config objects (with or without `filter_from` and `filter_subject`), parsing and serializing with `GmailTriggerConfigSchema` SHALL produce an equivalent object.
6. FOR ALL valid google_sheets agent config objects (with or without `row_template`), parsing and serializing with `GoogleSheetsAgentConfigSchema` SHALL produce an equivalent object.
