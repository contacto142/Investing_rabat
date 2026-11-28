// Capa de datos: Supabase si está configurado; si no, localStorage (modo demo).
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { IPC_CHILE } from './ipc.js';

export const TABLAS = ['titulares', 'activos', 'participaciones', 'compradores', 'ipc_anual'];
const KEY = 'rabat-demo-v1';
const uid = () => crypto.randomUUID();
const pk = t => (t === 'ipc_anual' ? 'anio' : 'id');

function seed() {
  const t = [
    { id: uid(), nombre: 'Sami', tipo: 'persona' },
    { id: uid(), nombre: 'Ignacia', tipo: 'persona' },
    { id: uid(), nombre: 'IS Inversiones SpA', tipo: 'empresa' },
    { id: uid(), nombre: 'Sociedad RABAT Ltda.', tipo: 'sociedad' },
  ];
  const a = [
    { id: uid(), categoria: 'inmobiliaria', nombre: 'Terreno Chicureo (ejemplo)', estado: 'En cartera', comuna: 'Colina',
      tipo_terreno: 'eriazo', m2_terreno: 5000, fecha_compra: '2021-03-15', valor_compra: 60000000, valor_estimado: 95000000,
      fecha_venta_planificada: '2027-12-31' },
    { id: uid(), categoria: 'inmobiliaria', nombre: 'Casa Viña (ejemplo)', estado: 'En venta', comuna: 'Viña del Mar',
      tipo_terreno: 'construccion', m2_terreno: 400, m2_construidos: 180, fecha_compra: '2023-06-01', valor_compra: 30000000,
      valor_estimado: 45000000, fecha_venta_planificada: '2026-12-31' },
    { id: uid(), categoria: 'acciones', nombre: 'ETF S&P 500 (ejemplo)', ticker: 'SPY', estado: 'En cartera',
      fecha_compra: '2025-02-10', valor_compra: 10000000, valor_estimado: 11000000 },
    { id: uid(), categoria: 'remate', nombre: 'Remate depto. Ñuñoa (ejemplo)', estado: 'En evaluación', comuna: 'Ñuñoa',
      tipo_terreno: 'construccion', fecha_compra: '2026-11-01', valor_compra: 40000000, valor_estimado: 65000000 },
  ];
  const p = [
    [0, 3, 50], [0, 1, 20], [0, 0, 30], [1, 1, 50], [1, 0, 50], [2, 2, 100], [3, 3, 100],
  ].map(([ai, ti, porcentaje]) => ({ id: uid(), activo_id: a[ai].id, titular_id: t[ti].id, porcentaje }));
  const c = [{ id: uid(), activo_id: a[1].id, nombre: 'Comprador ejemplo', contacto: '+56 9 0000 0000',
    oferta: 42000000, estado: 'Negociando', fecha: '2026-11-10' }];
  return { titulares: t, activos: a, participaciones: p, compradores: c, ipc_anual: IPC_CHILE };
}

class LocalStore {
  modo = 'demo';
  constructor() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY)); } catch {}
    this.d = d && d.activos ? d : seed();
    this.save();
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch {} }
  async session() { return { user: { email: 'modo demo' } }; }
  async loadAll() { return structuredClone(this.d); }
  async upsert(tabla, row) {
    const k = pk(tabla), list = this.d[tabla];
    if (k === 'id' && !row.id) row = { ...row, id: uid() };
    const i = list.findIndex(r => r[k] === row[k]);
    if (i >= 0) list[i] = { ...list[i], ...row }; else list.push(row);
    this.save();
    return row;
  }
  async remove(tabla, id) {
    this.d[tabla] = this.d[tabla].filter(r => r[pk(tabla)] !== id);
    if (tabla === 'activos') {
      this.d.participaciones = this.d.participaciones.filter(r => r.activo_id !== id);
      this.d.compradores = this.d.compradores.filter(r => r.activo_id !== id);
    }
    this.save();
  }
  async replaceParticipaciones(activoId, filas) {
    this.d.participaciones = this.d.participaciones.filter(r => r.activo_id !== activoId)
      .concat(filas.map(f => ({ id: uid(), activo_id: activoId, ...f })));
    this.save();
  }
  reset() { this.d = seed(); this.save(); }
}

class SupaStore {
  modo = 'supabase';
  constructor(createClient) { this.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY); }
  async session() { return (await this.sb.auth.getSession()).data.session; }
  async signIn(email, password) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }
  async signOut() { await this.sb.auth.signOut(); }
  async loadAll() {
    const out = {};
    await Promise.all(TABLAS.map(async t => {
      const { data, error } = await this.sb.from(t).select('*');
      if (error) throw error;
      out[t] = data;
    }));
    return out;
  }
  async upsert(tabla, row) {
    const clean = Object.fromEntries(Object.entries(row).filter(([k]) => !['owner_id', 'created_at', 'updated_at'].includes(k)));
    const { data, error } = await this.sb.from(tabla).upsert(clean, { onConflict: pk(tabla) }).select().single();
    if (error) throw error;
    return data;
  }
  async remove(tabla, id) {
    const { error } = await this.sb.from(tabla).delete().eq(pk(tabla), id);
    if (error) throw error;
  }
  async replaceParticipaciones(activoId, filas) {
    let r = await this.sb.from('participaciones').delete().eq('activo_id', activoId);
    if (r.error) throw r.error;
    if (!filas.length) return;
    r = await this.sb.from('participaciones').insert(filas.map(f => ({ activo_id: activoId, ...f })));
    if (r.error) throw r.error;
  }
}

export async function crearStore() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return new LocalStore();
  // supabase-js 2.45.4 (UMD) incluido en vendor/ para no depender de un CDN.
  await new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'vendor/supabase.js'; s.onload = ok; s.onerror = () => fail(new Error('No se pudo cargar supabase.js'));
    document.head.appendChild(s);
  });
  return new SupaStore(window.supabase.createClient);
}
