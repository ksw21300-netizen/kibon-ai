import { cookies } from "next/headers";
import { ensureReady } from "./ready";
import { listClients } from "./store";
import type { Client } from "./types";

export const CLIENT_COOKIE = "novis_client";

export async function getCurrentClient(): Promise<{ client: Client; clients: Client[] }> {
  await ensureReady();
  const clients = listClients();
  const cookieStore = await cookies();
  const id = cookieStore.get(CLIENT_COOKIE)?.value;
  const client = clients.find((c) => c.id === id) ?? clients[0];
  return { client, clients };
}

export function clientFromRequestCookies(
  cookieValue: string | undefined,
  clients: Client[],
): Client {
  return clients.find((c) => c.id === cookieValue) ?? clients[0];
}
