declare const process: { env: Record<string, string | undefined> };

const production = process.env.NODE_ENV === "production";

function required(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set.`);
    return value;
}

function secret(name: string, devFallback: string): string {
    return production ? required(name) : (process.env[name] ?? devFallback);
}

const port = Number(process.env.PORT ?? 8787);

function baseUrl(): string {
    const configured = process.env.BASE_URL;
    if (configured?.startsWith("http")) return configured;
    if (production) throw new Error("BASE_URL must be the full https URL the app is served from.");
    return `http://localhost:${port}`;
}

const APP_ORIGINS = production ? ["lofit://"] : ["lofit://", "exp://"];

function origins(): string[] {
    const configured = process.env.TRUSTED_ORIGINS;
    const listed = configured
        ? configured.split(",").map((origin) => origin.trim())
        : production
          ? []
          : ["http://localhost:5173"];
    return [...listed, ...APP_ORIGINS];
}

export const env = {
    databaseUrl: required("DATABASE_URL"),
    port,
    baseUrl: baseUrl(),
    webUrl: process.env.WEB_URL ?? (production ? baseUrl() : "http://localhost:5173"),
    authSecret: secret("AUTH_SECRET", "lofit-development-secret-change-in-production"),
    trustedOrigins: origins(),
    devUserEmail: process.env.DEV_USER_EMAIL ?? "dev@lofit.local",
    devUserPassword: process.env.DEV_USER_PASSWORD ?? "lofit-dev-password",
    clientIpHeader: production ? required("CLIENT_IP_HEADER").toLowerCase() : (process.env.CLIENT_IP_HEADER ?? "cf-connecting-ip"),
    anthropicApiKey: process.env.ANTHROPIC_API_KEY,
    priceRefreshMinutes: Number(process.env.PRICE_REFRESH_MINUTES ?? 60),
    webRoot: process.env.WEB_ROOT,
    migrationsDir: process.env.MIGRATIONS_DIR ?? "./drizzle",
    production,
};
