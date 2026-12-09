import type { Currency } from "@lofit/domain";
import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

const fields = inferAdditionalFields({ user: { currency: { type: "string", required: false } } });

type AuthClient = ReturnType<typeof createAuthClient<{ plugins: [typeof fields] }>>;

type AuthPlugins = NonNullable<Parameters<typeof createAuthClient>[0]>["plugins"];

let client: AuthClient | undefined;

export function configureAuth(baseUrl: string, plugins: AuthPlugins = []): AuthClient {
    client = createAuthClient({
        baseURL: `${baseUrl}/api/auth`,
        plugins: [fields, ...(plugins ?? [])],
    }) as unknown as AuthClient;
    return client;
}

function auth(): AuthClient {
    if (!client) throw new Error("Call configureAuth(baseUrl) before using the session.");
    return client;
}

export function useSession() {
    return auth().useSession();
}

export async function signIn(email: string, password: string): Promise<void> {
    const { error } = await auth().signIn.email({ email, password });
    if (error) throw new Error(error.message ?? "Those details did not work.");
}

export async function signUp(name: string, email: string, password: string, currency: Currency): Promise<void> {
    const { error } = await auth().signUp.email({ name, email, password, currency });
    if (error) throw new Error(error.message ?? "That account could not be created.");
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const { error } = await auth().changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
    if (error) throw new Error(error.message ?? "The password could not be changed.");
}

export async function signOut(): Promise<void> {
    await auth().signOut();
}

export async function deleteUser(password: string): Promise<void> {
    const { error } = await auth().deleteUser({ password });
    if (error) throw new Error(error.message ?? "The account could not be deleted.");
}

export async function fetchConnectingApp(clientId: string): Promise<string> {
    const { data, error } = await auth().$fetch<{ client_name?: string }>("/oauth2/public-client", {
        query: { client_id: clientId },
    });
    if (error) throw new Error("This app is not registered with lofit.");
    return data.client_name?.trim() || "An app";
}

export async function answerConnection(accept: boolean, query: string): Promise<string> {
    const { data, error } = await auth().$fetch<{ url?: string }>("/oauth2/consent", {
        method: "POST",
        body: { accept, oauth_query: query },
    });
    if (error || !data.url) throw new Error("This request has expired. Start again from your AI app.");
    return data.url;
}
