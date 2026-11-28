# RABAT · Portafolio de inversiones

Dashboard para administrar propiedades, acciones/ETF y remates judiciales: a nombre de quién
están (personas, empresas, sociedades y su % de participación), fecha de compra, fecha de venta
planificada, posibles compradores, terreno eriazo o con construcción, y el **valor mínimo de venta
ajustado por IPC de Chile**.

## Valor mínimo por IPC

`mínimo = valor de compra × Π (1 + IPC del año) ^ (días tenidos en ese año / días del año)`

- IPC = variación de 12 meses a diciembre (INE). La tabla viene precargada desde 2000 y se edita en la pestaña "Inflación (IPC)".
- Años sin dato (el año en curso y el futuro) usan una tasa supuesta (3% por defecto, meta del Banco Central) y se marcan con `*`.
- Se calcula hasta hoy, hasta la fecha de venta real si ya se vendió, y también hasta la fecha de venta planificada.

## Valor estimado

Cada activo puede tener una plusvalía anual en % (botones 0/5/10/15/20 o barra). El valor estimado suma, año calendario a año calendario, el IPC de ese año más la plusvalía: `compra × Π (1 + IPC_año)^f × (1 + %)^f`, con f = días tenidos ese año / días del año. El detalle de cada propiedad muestra la tabla año a año. Si el % queda vacío se usa un valor fijo en pesos.

## Estructura

- `public/` sitio estático (HTML + JS sin build). `ipc.js` tiene el cálculo, `store.js` la capa de datos.
- `supabase/migrations/` esquema de base de datos con RLS (cada usuario ve solo sus filas).
- `netlify.toml` publica la carpeta `public`.

## Modo demo vs Supabase

Si `public/config.js` está vacío, la app funciona en **modo demo** y guarda en el navegador.
Para usar Supabase:

1. Aplicar `supabase/migrations/20261128000000_init.sql` al proyecto.
2. Crear el usuario en Supabase → Authentication → Users, y desactivar los registros públicos (Sign-ups).
3. La URL del proyecto y la clave anon van en `public/config.js` (ya configurado para el proyecto Supabase "RABAT").

`public/vendor/supabase.js` es supabase-js 2.45.4 (UMD, licencia MIT) incluido para no depender de un CDN.

## Correr localmente

```
cd public && python3 -m http.server 8000
```
