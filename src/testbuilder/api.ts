// Datos del Test Builder en Supabase (tablas tb_* y kb_docs; ver la migración 20261217180000).
import { supabase, unwrap } from '../lib/supabase';
import type { AgentId, ConnectionId } from './agents';

export type StepStatus = 'sin_empezar' | 'trabajando' | 'esperando' | 'listo';

export type TbTest = {
  id: string; user_id: string; name: string; product: string; niche: string; current_step: string;
  archived: boolean; created_at: string; updated_at: string;
};
export type TbStep = {
  test_id: string; step: string; status: StepStatus; waiting_for: string; summary: string;
  output: Record<string, unknown>; session_id: string | null; updated_at: string;
};
export type TbMessage = { id: number; test_id: string | null; agent: string; role: 'user' | 'assistant'; content: string; created_at: string };
export type TbCost = { test_id: string; unit_cost: number; currency: 'ARS' | 'USD'; units_note: string; notes: string; set_at: string };
export type TbConnection = { provider: ConnectionId; status: 'pendiente' | 'conectado' | 'error'; detail: Record<string, unknown>; verified_at: string | null };
export type KbHit = { slug: string; kind: string; title: string; snippet: string; rank: number };
export type KbDoc = { slug: string; kind: string; title: string; body: string };

export async function listTests(): Promise<TbTest[]> {
  return (unwrap(await supabase.from('tb_tests').select('*').eq('archived', false).order('created_at', { ascending: false })) ?? []) as TbTest[];
}

export async function createTest(fields: { name: string; product?: string; niche?: string }): Promise<TbTest> {
  return unwrap(await supabase.from('tb_tests').insert({ name: fields.name.slice(0, 120), product: fields.product ?? '', niche: fields.niche ?? '' }).select('*').single()) as TbTest;
}

export async function updateTest(id: string, fields: Partial<Pick<TbTest, 'name' | 'product' | 'niche' | 'current_step' | 'archived'>>) {
  unwrap(await supabase.from('tb_tests').update(fields).eq('id', id));
}

export async function listSteps(testId: string): Promise<TbStep[]> {
  return (unwrap(await supabase.from('tb_steps').select('*').eq('test_id', testId)) ?? []) as TbStep[];
}

export async function saveStep(testId: string, step: AgentId, fields: Partial<Pick<TbStep, 'status' | 'waiting_for' | 'summary' | 'output' | 'session_id'>>) {
  return unwrap(await supabase.from('tb_steps').upsert({ test_id: testId, step, ...fields }, { onConflict: 'test_id,step' }).select('*').single()) as TbStep;
}

export async function getCost(testId: string): Promise<TbCost | null> {
  return unwrap(await supabase.from('tb_costs').select('*').eq('test_id', testId).maybeSingle());
}

export async function listMessages(testId: string | null, agent: AgentId, limit = 200): Promise<TbMessage[]> {
  let q = supabase.from('tb_messages').select('id,test_id,agent,role,content,created_at').eq('agent', agent).order('created_at', { ascending: true }).limit(limit);
  q = testId ? q.eq('test_id', testId) : q.is('test_id', null);
  return (unwrap(await q) ?? []) as TbMessage[];
}

export async function addMessage(testId: string | null, agent: AgentId, role: 'user' | 'assistant', content: string) {
  return unwrap(await supabase.from('tb_messages').insert({ test_id: testId, agent, role, content: content.slice(0, 200_000) }).select('id,test_id,agent,role,content,created_at').single()) as TbMessage;
}

export async function listConnections(): Promise<TbConnection[]> {
  return (unwrap(await supabase.from('tb_connections').select('provider,status,detail,verified_at')) ?? []) as TbConnection[];
}

export async function setConnection(provider: ConnectionId, status: TbConnection['status'], detail: Record<string, unknown> = {}) {
  unwrap(await supabase.from('tb_connections').upsert({ provider, status, detail, verified_at: status === 'conectado' ? new Date().toISOString() : null }, { onConflict: 'user_id,provider' }));
}

export async function kbSearch(q: string, agent: AgentId | null, n = 6): Promise<KbHit[]> {
  const hits = unwrap(await supabase.rpc('kb_search', { q, agent, n })) as KbHit[];
  if (hits.length || !agent) return hits;
  // Sin resultados en lo del agente: se busca en todo el cerebro
  return unwrap(await supabase.rpc('kb_search', { q, agent: null, n })) as KbHit[];
}

/** Un documento entero; si está partido, junta sus partes. */
export async function kbRead(slug: string): Promise<KbDoc | null> {
  const one = unwrap(await supabase.from('kb_docs').select('slug,kind,title,body').eq('slug', slug).maybeSingle()) as KbDoc | null;
  if (one) return one;
  const parts = unwrap(await supabase.from('kb_docs').select('slug,kind,title,body').like('slug', `${slug.replace(/[%_]/g, '')}.p%`).order('slug')) as KbDoc[];
  if (!parts.length) return null;
  parts.sort((a, b) => Number(a.slug.split('.p').pop()) - Number(b.slug.split('.p').pop()));
  return { slug, kind: parts[0].kind, title: parts[0].title.replace(/ \(parte \d+ de \d+\)$/, ''), body: parts.map((p) => p.body).join('\n\n') };
}
