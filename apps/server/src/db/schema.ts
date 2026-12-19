import {
    ASSET_TYPES,
    PROVENANCES,
    TAG_KINDS,
    TRADE_SIDES,
    TRADE_SOURCES,
    TRANSACTION_KINDS,
} from "@lofit/domain";
import type {
    AccountChange,
    AccountDetail,
    AnalysisRange,
    Cadence,
    Cents,
    InsightConfidence,
    InsightDriver,
    InsightStatus,
    QuoteRef,
} from "@lofit/domain";
import { sql } from "drizzle-orm";
import {
    bigint,
    boolean,
    check,
    date,
    doublePrecision,
    foreignKey,
    index,
    integer,
    jsonb,
    numeric,
    pgEnum,
    pgTable,
    primaryKey,
    text,
    timestamp,
    unique,
    uniqueIndex,
    uuid,
} from "drizzle-orm/pg-core";

export const provenance = pgEnum("provenance", PROVENANCES);
export const assetType = pgEnum("asset_type", ASSET_TYPES);
export const transactionKind = pgEnum("transaction_kind", TRANSACTION_KINDS);
export const tagKind = pgEnum("tag_kind", TAG_KINDS);
export const tradeSide = pgEnum("trade_side", TRADE_SIDES);
export const tradeSource = pgEnum("trade_source", TRADE_SOURCES);

const money = (name: string) => bigint(name, { mode: "number" }).$type<Cents>();

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable("users", {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    currency: text("currency").notNull().default("EUR"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
});

export const authSessions = pgTable(
    "auth_sessions",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        token: text("token").notNull().unique(),
        expiresAt: instant("expires_at").notNull(),
        ipAddress: text("ip_address"),
        userAgent: text("user_agent"),
        createdAt: instant("created_at").notNull().defaultNow(),
        updatedAt: instant("updated_at").notNull().defaultNow(),
    },
    (table) => [index("auth_sessions_user_idx").on(table.userId)],
);

export const authAccounts = pgTable(
    "auth_accounts",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        accountId: text("account_id").notNull(),
        providerId: text("provider_id").notNull(),
        password: text("password"),
        accessToken: text("access_token"),
        refreshToken: text("refresh_token"),
        idToken: text("id_token"),
        accessTokenExpiresAt: instant("access_token_expires_at"),
        refreshTokenExpiresAt: instant("refresh_token_expires_at"),
        scope: text("scope"),
        createdAt: instant("created_at").notNull().defaultNow(),
        updatedAt: instant("updated_at").notNull().defaultNow(),
    },
    (table) => [
        unique("auth_accounts_provider_unique").on(table.providerId, table.accountId),
        index("auth_accounts_user_idx").on(table.userId),
    ],
);

export const authVerifications = pgTable(
    "auth_verifications",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        identifier: text("identifier").notNull(),
        value: text("value").notNull(),
        expiresAt: instant("expires_at").notNull(),
        createdAt: instant("created_at").notNull().defaultNow(),
        updatedAt: instant("updated_at").notNull().defaultNow(),
    },
    (table) => [index("auth_verifications_identifier_idx").on(table.identifier)],
);

export const groups = pgTable(
    "groups",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        name: text("name").notNull(),
        position: integer("position").notNull(),
        invests: boolean("invests").notNull().default(false),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        unique("groups_id_user_unique").on(t.id, t.userId),
        uniqueIndex("groups_user_name_unique").on(t.userId, sql`lower(${t.name})`),
    ],
);

const owner = () =>
    uuid("user_id")
        .notNull()
        .references(() => users.id, { onDelete: "cascade" });

export const accounts = pgTable(
    "accounts",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        name: text("name").notNull(),
        subtitle: text("subtitle").notNull(),
        groupId: uuid("group_id").notNull(),
        balance: money("balance").notNull(),
        currency: text("currency").notNull().default("EUR"),
        provenance: provenance("provenance").notNull(),
        lastSyncedAt: instant("last_synced_at"),
        statedAt: instant("stated_at"),
        change: jsonb("change").$type<AccountChange>(),
        details: jsonb("details").$type<readonly AccountDetail[]>(),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        unique("accounts_id_user_unique").on(t.id, t.userId),
        foreignKey({
            name: "accounts_group_fk",
            columns: [t.groupId, t.userId],
            foreignColumns: [groups.id, groups.userId],
        }),
        index("accounts_user_idx").on(t.userId),
    ],
);

export const holdings = pgTable(
    "holdings",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        symbol: text("symbol").notNull(),
        name: text("name").notNull(),
        type: assetType("type").notNull(),
        accountId: uuid("account_id").notNull(),
        cost: money("cost").notNull(),
        costCurrency: text("cost_currency").notNull().default("EUR"),
        heldSince: date("held_since", { mode: "string" }).notNull().defaultNow(),
        quantity: numeric("quantity", { precision: 28, scale: 10, mode: "number" }).notNull(),
        price: money("price").notNull(),
        nativePrice: money("native_price"),
        previousClose: money("previous_close"),
        currency: text("currency"),
        pricedAt: instant("priced_at"),
        quote: jsonb("quote").$type<QuoteRef>(),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        unique("holdings_position_unique").on(t.userId, t.symbol, t.accountId),
        foreignKey({
            name: "holdings_account_fk",
            columns: [t.accountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }),
        check("holdings_quantity_positive", sql`${t.quantity} > 0`),
    ],
);

export const holdingTrades = pgTable(
    "holding_trades",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        holdingId: uuid("holding_id")
            .notNull()
            .references(() => holdings.id, { onDelete: "cascade" }),
        side: tradeSide("side").notNull(),
        source: tradeSource("source").notNull().default("manual"),
        day: date("day", { mode: "string" }).notNull().defaultNow(),
        quantity: numeric("quantity", { precision: 28, scale: 10, mode: "number" }).notNull(),
        price: money("price").notNull(),
        currency: text("currency").notNull(),
        cost: money("cost").notNull(),
        costCurrency: text("cost_currency").notNull(),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        index("holding_trades_holding_idx").on(t.holdingId, t.day.desc()),
        check("holding_trades_quantity_positive", sql`${t.quantity} > 0`),
    ],
);

export const insights = pgTable(
    "insights",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        symbol: text("symbol").notNull(),
        name: text("name").notNull(),
        range: text("range").$type<AnalysisRange>().notNull(),
        fromDay: date("from_day", { mode: "string" }).notNull(),
        toDay: date("to_day", { mode: "string" }).notNull(),
        movePct: doublePrecision("move_pct").notNull(),
        currency: text("currency").notNull(),
        status: text("status").$type<InsightStatus>().notNull(),
        summary: text("summary"),
        outlook: text("outlook"),
        confidence: text("confidence").$type<InsightConfidence>(),
        drivers: jsonb("drivers").$type<InsightDriver[]>().notNull().default([]),
        requestedAt: instant("requested_at").notNull().defaultNow(),
    },
    (t) => [index("insights_user_requested_idx").on(t.userId, t.requestedAt)],
);

export const tags = pgTable(
    "tags",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        name: text("name").notNull(),
        kind: tagKind("kind").notNull().default("expense"),
        position: integer("position").notNull(),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        uniqueIndex("tags_user_kind_name_unique").on(t.userId, t.kind, sql`lower(${t.name})`),
        unique("tags_id_user_unique").on(t.id, t.userId),
    ],
);

export const transactions = pgTable(
    "transactions",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        name: text("name").notNull(),
        kind: transactionKind("kind").notNull(),
        accountId: uuid("account_id").notNull(),
        toAccountId: uuid("to_account_id"),
        amount: money("amount").notNull(),
        toAmount: money("to_amount"),
        originalAmount: money("original_amount"),
        originalCurrency: text("original_currency"),
        occurredAt: instant("occurred_at").notNull(),
        createdAt: instant("created_at").notNull().defaultNow(),
        tripId: uuid("trip_id").references(() => trips.id, { onDelete: "cascade" }),
        tripExpenseId: uuid("trip_expense_id").references(() => tripExpenses.id, { onDelete: "cascade" }),
        tripPaymentId: uuid("trip_payment_id").references(() => tripPayments.id, { onDelete: "cascade" }),
    },
    (t) => [
        foreignKey({
            name: "transactions_account_fk",
            columns: [t.accountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }),
        foreignKey({
            name: "transactions_to_account_fk",
            columns: [t.toAccountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }),
        unique("transactions_id_user_unique").on(t.id, t.userId),
        index("transactions_user_occurred_idx").on(t.userId, t.occurredAt.desc()),
        check("transactions_destination_only_on_transfer", sql`${t.toAccountId} is null or ${t.kind} = 'transfer'`),
        check("transactions_not_to_itself", sql`${t.toAccountId} is null or ${t.toAccountId} <> ${t.accountId}`),
    ],
);

export const recurring = pgTable(
    "recurring",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        name: text("name").notNull(),
        kind: transactionKind("kind").notNull(),
        tagIds: jsonb("tag_ids").$type<string[]>().notNull().default([]),
        accountId: uuid("account_id").notNull(),
        toAccountId: uuid("to_account_id"),
        amount: money("amount").notNull(),
        toAmount: money("to_amount"),
        currency: text("currency").notNull(),
        cadence: text("cadence").$type<Cadence>().notNull(),
        anchor: date("anchor", { mode: "string" }).notNull(),
        nextDue: date("next_due", { mode: "string" }).notNull(),
        paused: boolean("paused").notNull().default(false),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        foreignKey({
            name: "recurring_account_fk",
            columns: [t.accountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }).onDelete("cascade"),
        foreignKey({
            name: "recurring_to_account_fk",
            columns: [t.toAccountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }).onDelete("cascade"),
        index("recurring_due_idx").on(t.nextDue),
    ],
);

export const recurringBuys = pgTable(
    "recurring_buys",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        symbol: text("symbol").notNull(),
        name: text("name").notNull(),
        type: assetType("type").notNull(),
        quote: jsonb("quote").$type<QuoteRef>(),
        accountId: uuid("account_id").notNull(),
        fromAccountId: uuid("from_account_id"),
        amount: money("amount"),
        quantity: numeric("quantity", { precision: 28, scale: 10, mode: "number" }),
        currency: text("currency").notNull(),
        price: money("price").notNull(),
        priceCurrency: text("price_currency").notNull(),
        cadence: text("cadence").$type<Cadence>().notNull(),
        anchor: date("anchor", { mode: "string" }).notNull(),
        nextDue: date("next_due", { mode: "string" }).notNull(),
        paused: boolean("paused").notNull().default(false),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        foreignKey({
            name: "recurring_buys_account_fk",
            columns: [t.accountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }).onDelete("cascade"),
        foreignKey({
            name: "recurring_buys_from_account_fk",
            columns: [t.fromAccountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }).onDelete("cascade"),
        check("recurring_buys_one_basis", sql`(${t.amount} is null) <> (${t.quantity} is null)`),
        index("recurring_buys_due_idx").on(t.nextDue),
    ],
);

export const transactionTags = pgTable(
    "transaction_tags",
    {
        transactionId: uuid("transaction_id").notNull(),
        tagId: uuid("tag_id").notNull(),
        userId: owner(),
        position: integer("position").notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.transactionId, t.tagId] }),
        foreignKey({
            name: "transaction_tags_transaction_fk",
            columns: [t.transactionId, t.userId],
            foreignColumns: [transactions.id, transactions.userId],
        }).onDelete("cascade"),
        foreignKey({
            name: "transaction_tags_tag_fk",
            columns: [t.tagId, t.userId],
            foreignColumns: [tags.id, tags.userId],
        }),
        uniqueIndex("transaction_tags_one_owner").on(t.transactionId).where(sql`${t.position} = 0`),
        index("transaction_tags_tag_idx").on(t.userId, t.tagId),
    ],
);

export const budgets = pgTable(
    "budgets",
    {
        userId: owner(),
        tagId: uuid("tag_id").notNull(),
        limit: money("monthly_limit").notNull(),
        currency: text("currency").notNull().default("EUR"),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.tagId] }),
        foreignKey({
            name: "budgets_tag_fk",
            columns: [t.tagId, t.userId],
            foreignColumns: [tags.id, tags.userId],
        }),
    ],
);

export const snapshots = pgTable(
    "snapshots",
    {
        userId: owner(),
        day: date("day", { mode: "string" }).notNull(),
        groupId: uuid("group_id").notNull(),
        amount: money("amount").notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.day, t.groupId] }),
        foreignKey({
            name: "snapshots_group_fk",
            columns: [t.groupId, t.userId],
            foreignColumns: [groups.id, groups.userId],
        }),
    ],
);

export const fxRates = pgTable(
    "fx_rates",
    {
        day: date("day", { mode: "string" }).notNull(),
        currency: text("currency").notNull(),
        perEuro: numeric("per_euro", { precision: 18, scale: 8, mode: "number" }).notNull(),
    },
    (t) => [primaryKey({ columns: [t.day, t.currency] })],
);

export const priceSeries = pgTable("price_series", {
    key: text("key").primaryKey(),
    currency: text("currency").notNull(),
    fetchedAt: instant("fetched_at").notNull(),
});

export const priceCloses = pgTable(
    "price_closes",
    {
        key: text("key")
            .notNull()
            .references(() => priceSeries.key, { onDelete: "cascade" }),
        day: date("day", { mode: "string" }).notNull(),
        close: money("close").notNull(),
    },
    (t) => [primaryKey({ columns: [t.key, t.day] })],
);

export const trips = pgTable(
    "trips",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        userId: owner(),
        name: text("name").notNull(),
        currency: text("currency").notNull(),
        accountId: uuid("account_id").notNull(),
        shareToken: text("share_token").unique(),
        editToken: text("edit_token").unique(),
        managedBy: text("managed_by"),
        settledAt: instant("settled_at"),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        foreignKey({
            name: "trips_account_fk",
            columns: [t.accountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }),
        index("trips_user_idx").on(t.userId),
    ],
);

const trip = () =>
    uuid("trip_id")
        .notNull()
        .references(() => trips.id, { onDelete: "cascade" });

export const tripMembers = pgTable(
    "trip_members",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        tripId: trip(),
        userId: owner(),
        name: text("name").notNull(),
        self: boolean("self").notNull().default(false),
        position: integer("position").notNull(),
    },
    (t) => [index("trip_members_trip_idx").on(t.tripId)],
);

export const tripExpenses = pgTable(
    "trip_expenses",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        tripId: trip(),
        userId: owner(),
        name: text("name").notNull(),
        amount: money("amount").notNull(),
        originalAmount: money("original_amount"),
        originalCurrency: text("original_currency"),
        paidBy: uuid("paid_by")
            .notNull()
            .references(() => tripMembers.id),
        accountId: uuid("account_id"),
        shares: jsonb("shares").$type<string[]>().notNull(),
        addedBy: uuid("added_by").references(() => tripMembers.id),
        tagIds: jsonb("tag_ids").$type<string[]>().notNull().default([]),
        occurredAt: instant("occurred_at").notNull(),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        foreignKey({
            name: "trip_expenses_account_fk",
            columns: [t.accountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }),
        index("trip_expenses_trip_idx").on(t.tripId),
        check("trip_expenses_amount_positive", sql`${t.amount} > 0`),
    ],
);

export const tripPayments = pgTable(
    "trip_payments",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        tripId: trip(),
        userId: owner(),
        fromMember: uuid("from_member")
            .notNull()
            .references(() => tripMembers.id),
        toMember: uuid("to_member")
            .notNull()
            .references(() => tripMembers.id),
        amount: money("amount").notNull(),
        accountId: uuid("account_id"),
        confirmed: boolean("confirmed").notNull().default(true),
        addedBy: uuid("added_by").references(() => tripMembers.id),
        occurredAt: instant("occurred_at").notNull(),
        createdAt: instant("created_at").notNull().defaultNow(),
    },
    (t) => [
        foreignKey({
            name: "trip_payments_account_fk",
            columns: [t.accountId, t.userId],
            foreignColumns: [accounts.id, accounts.userId],
        }),
        index("trip_payments_trip_idx").on(t.tripId),
        check("trip_payments_amount_positive", sql`${t.amount} > 0`),
    ],
);

const list = (name: string) => text(name).array();

export const oauthClients = pgTable("oauth_clients", {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: list("scopes"),
    clientCredentialsScopes: list("client_credentials_scopes"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: list("contacts"),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: list("redirect_uris").notNull(),
    postLogoutRedirectUris: list("post_logout_redirect_uris"),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: list("grant_types"),
    responseTypes: list("response_types"),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens"),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata"),
});

export const oauthResources = pgTable("oauth_resources", {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull().unique(),
    name: text("name").notNull(),
    accessTokenTtl: integer("access_token_ttl"),
    refreshTokenTtl: integer("refresh_token_ttl"),
    signingAlgorithm: text("signing_algorithm"),
    signingKeyId: text("signing_key_id"),
    allowedScopes: list("allowed_scopes"),
    customClaims: jsonb("custom_claims"),
    dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required"),
    disabled: boolean("disabled").default(false),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
    policyVersion: integer("policy_version"),
    metadata: jsonb("metadata"),
});

export const oauthClientResources = pgTable(
    "oauth_client_resources",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        clientId: text("client_id")
            .notNull()
            .references(() => oauthClients.clientId, { onDelete: "cascade" }),
        resourceId: text("resource_id")
            .notNull()
            .references(() => oauthResources.identifier, { onDelete: "cascade" }),
        metadata: jsonb("metadata"),
        createdAt: instant("created_at"),
    },
    (table) => [unique("oauth_client_resources_unique").on(table.clientId, table.resourceId)],
);

export const oauthRefreshTokens = pgTable(
    "oauth_refresh_tokens",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        token: text("token").notNull().unique(),
        clientId: text("client_id")
            .notNull()
            .references(() => oauthClients.clientId, { onDelete: "cascade" }),
        sessionId: uuid("session_id").references(() => authSessions.id, { onDelete: "set null" }),
        userId: uuid("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),
        referenceId: text("reference_id"),
        authorizationCodeId: text("authorization_code_id"),
        resources: list("resources"),
        requestedUserInfoClaims: list("requested_user_info_claims"),
        expiresAt: instant("expires_at").notNull(),
        createdAt: instant("created_at").notNull(),
        revoked: instant("revoked"),
        rotatedAt: instant("rotated_at"),
        rotationReplayResponse: text("rotation_replay_response"),
        rotationReplayExpiresAt: instant("rotation_replay_expires_at"),
        authTime: instant("auth_time"),
        confirmation: jsonb("confirmation"),
        scopes: list("scopes").notNull(),
    },
    (table) => [index("oauth_refresh_tokens_user_idx").on(table.userId, table.clientId)],
);

export const oauthAccessTokens = pgTable("oauth_access_tokens", {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
        .notNull()
        .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    sessionId: uuid("session_id").references(() => authSessions.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: list("resources"),
    requestedUserInfoClaims: list("requested_user_info_claims"),
    refreshId: uuid("refresh_id").references(() => oauthRefreshTokens.id, { onDelete: "cascade" }),
    expiresAt: instant("expires_at").notNull(),
    createdAt: instant("created_at").notNull(),
    revoked: instant("revoked"),
    confirmation: jsonb("confirmation"),
    scopes: list("scopes").notNull(),
});

export const oauthConsents = pgTable(
    "oauth_consents",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        clientId: text("client_id")
            .notNull()
            .references(() => oauthClients.clientId, { onDelete: "cascade" }),
        userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
        referenceId: text("reference_id"),
        resources: list("resources"),
        requestedUserInfoClaims: list("requested_user_info_claims"),
        scopes: list("scopes").notNull(),
        createdAt: instant("created_at").notNull(),
        updatedAt: instant("updated_at").notNull(),
    },
    (table) => [index("oauth_consents_user_idx").on(table.userId)],
);

export const oauthClientAssertions = pgTable("oauth_client_assertions", {
    id: text("id").primaryKey(),
    expiresAt: instant("expires_at").notNull(),
});

export const authJwks = pgTable("auth_jwks", {
    id: uuid("id").primaryKey().defaultRandom(),
    publicKey: text("public_key").notNull(),
    privateKey: text("private_key").notNull(),
    createdAt: instant("created_at").notNull(),
    expiresAt: instant("expires_at"),
    alg: text("alg"),
    crv: text("crv"),
});
