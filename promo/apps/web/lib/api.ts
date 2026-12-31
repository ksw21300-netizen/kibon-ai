import { NextRequest, NextResponse } from "next/server";
import { ensureReady } from "./ready";
import { listClients } from "./store";
import { CLIENT_COOKIE } from "./context";
import type { Client } from "./types";

export function ok<T>(data: T, init?: number) {
  return NextResponse.json(data, { status: init ?? 200 });
}

export function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function requestClient(req: NextRequest): Promise<Client> {
  await ensureReady();
  const clients = listClients();
  const id = req.cookies.get(CLIENT_COOKIE)?.value;
  const client = clients.find((c) => c.id === id) ?? clients[0];
  if (!client) throw new Error("고객사가 없습니다.");
  return client;
}

export async function readJson<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

export function errorResponse(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  console.error("[api]", message);
  return NextResponse.json({ error: message }, { status: 500 });
}
