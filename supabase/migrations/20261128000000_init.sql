-- RABAT · Portafolio de inversiones
-- Esquema inicial. Cada fila pertenece al usuario que la crea (owner_id) y RLS
-- impide que otro usuario la vea o la modifique.

create extension if not exists pgcrypto;

-- Personas naturales, empresas y sociedades que pueden ser dueñas de un activo.
create table public.titulares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre text not null,
  tipo text not null default 'persona' check (tipo in ('persona','empresa','sociedad')),
  rut text,
  notas text,
  created_at timestamptz not null default now()
);

-- Activos: propiedades, acciones/ETF y remates judiciales.
create table public.activos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  categoria text not null check (categoria in ('inmobiliaria','acciones','remate')),
  nombre text not null,
  estado text not null default 'En cartera'
    check (estado in ('En cartera','En venta','Vendida','En evaluación')),
  -- Datos inmobiliarios
  direccion text,
  comuna text,
  rol_sii text,
  tipo_terreno text check (tipo_terreno in ('eriazo','construccion')),
  m2_terreno numeric,
  m2_construidos numeric,
  -- Fechas y valores (CLP)
  fecha_compra date not null,
  valor_compra numeric not null check (valor_compra >= 0),
  valor_estimado numeric,
  fecha_venta_planificada date,
  fecha_venta_real date,
  valor_venta numeric,
  -- Acciones / ETF
  ticker text,
  cantidad numeric,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Quién es dueño de qué y en qué porcentaje (deben sumar 100 por activo; lo valida la app).
create table public.participaciones (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  activo_id uuid not null references public.activos(id) on delete cascade,
  titular_id uuid not null references public.titulares(id) on delete restrict,
  porcentaje numeric not null check (porcentaje > 0 and porcentaje <= 100),
  unique (activo_id, titular_id)
);

-- Posibles compradores de un activo.
create table public.compradores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  activo_id uuid not null references public.activos(id) on delete cascade,
  nombre text not null,
  contacto text,
  oferta numeric,
  estado text not null default 'Interesado'
    check (estado in ('Interesado','Negociando','Oferta formal','Descartado','Cerró')),
  fecha date default current_date,
  notas text,
  created_at timestamptz not null default now()
);

-- IPC anual de Chile (variación diciembre a diciembre, %). Tabla de referencia
-- compartida por los usuarios autenticados; editable desde la app.
create table public.ipc_anual (
  anio int primary key,
  variacion numeric not null,
  estimado boolean not null default false,
  fuente text
);

create index on public.activos (owner_id, categoria);
create index on public.participaciones (activo_id);
create index on public.compradores (activo_id);

alter table public.titulares enable row level security;
alter table public.activos enable row level security;
alter table public.participaciones enable row level security;
alter table public.compradores enable row level security;
alter table public.ipc_anual enable row level security;

create policy "propios" on public.titulares for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "propios" on public.activos for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "propios" on public.participaciones for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "propios" on public.compradores for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "leer ipc" on public.ipc_anual for select to authenticated using (true);
create policy "editar ipc" on public.ipc_anual for all to authenticated using (true) with check (true);

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger activos_updated before update on public.activos
  for each row execute function public.touch_updated_at();

-- IPC Chile, variación 12 meses a diciembre (INE). 2026 es una estimación (meta BCCh 3%)
-- hasta que el INE publique el dato de diciembre 2026 (enero 2027).
insert into public.ipc_anual (anio, variacion, estimado, fuente) values
 (2000,4.5,false,'INE'),(2001,2.6,false,'INE'),(2002,2.8,false,'INE'),(2003,1.1,false,'INE'),
 (2004,2.4,false,'INE'),(2005,3.7,false,'INE'),(2006,2.6,false,'INE'),(2007,7.8,false,'INE'),
 (2008,7.1,false,'INE'),(2009,-1.4,false,'INE'),(2010,3.0,false,'INE'),(2011,4.4,false,'INE'),
 (2012,1.5,false,'INE'),(2013,3.0,false,'INE'),(2014,4.6,false,'INE'),(2015,4.4,false,'INE'),
 (2016,2.7,false,'INE'),(2017,2.3,false,'INE'),(2018,2.6,false,'INE'),(2019,3.0,false,'INE'),
 (2020,3.0,false,'INE'),(2021,7.2,false,'INE'),(2022,12.8,false,'INE'),(2023,3.9,false,'INE'),
 (2024,4.5,false,'INE'),(2025,3.5,false,'INE'),(2026,3.0,true,'Estimado (meta BCCh)')
on conflict (anio) do nothing;
