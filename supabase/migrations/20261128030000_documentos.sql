-- Documentos adjuntos a cada activo (escrituras, certificados, planos, etc.).
-- Los archivos van en el bucket privado "documentos", en la carpeta {usuario}/{activo}/.

create table public.documentos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  activo_id uuid not null references public.activos(id) on delete cascade,
  nombre text not null,
  tipo_doc text not null default 'Otro',
  path text not null unique,
  tamano bigint,
  mime text,
  created_at timestamptz not null default now()
);
create index on public.documentos (activo_id);
alter table public.documentos enable row level security;
create policy "propios" on public.documentos for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit)
values ('documentos', 'documentos', false, 52428800)
on conflict (id) do nothing;

create policy "documentos: leer propios" on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "documentos: subir propios" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "documentos: borrar propios" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = (select auth.uid())::text);
