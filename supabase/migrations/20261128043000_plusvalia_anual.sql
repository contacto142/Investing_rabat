alter table public.activos add column plusvalia_anual numeric check (plusvalia_anual > -100 and plusvalia_anual <= 200);
comment on column public.activos.plusvalia_anual is 'Plusvalía anual esperada en %. Valor estimado = valor_compra * (1+p)^(años desde la compra).';
