// Cálculo del valor mínimo de venta ajustado por IPC de Chile.
//
// Regla: el valor de compra se capitaliza con la variación anual del IPC de cada año
// calendario, proporcional a los días de ese año en que se tuvo el activo.
//   factor = Π (1 + ipc_año) ^ (días del año en tenencia / días del año)
// Si falta el IPC de un año (futuro), se usa `ipcFuturo` y el tramo se marca como estimado.

export const IPC_CHILE = [
  [2000,4.5],[2001,2.6],[2002,2.8],[2003,1.1],[2004,2.4],[2005,3.7],[2006,2.6],[2007,7.8],
  [2008,7.1],[2009,-1.4],[2010,3.0],[2011,4.4],[2012,1.5],[2013,3.0],[2014,4.6],[2015,4.4],
  [2016,2.7],[2017,2.3],[2018,2.6],[2019,3.0],[2020,3.0],[2021,7.2],[2022,12.8],[2023,3.9],
  [2024,4.5],[2025,3.5],
].map(([anio, variacion]) => ({ anio, variacion, estimado: false, fuente: 'INE' }))
  .concat([{ anio: 2026, variacion: 3.0, estimado: true, fuente: 'Estimado (meta BCCh)' }]);

const DAY = 86400000;
const utc = d => {
  if (d instanceof Date) return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, dd);
};

export function ajusteIPC(valor, desde, hasta, tabla, ipcFuturo = 3.0) {
  const t0 = utc(desde), t1 = utc(hasta);
  const porAnio = new Map(tabla.map(r => [Number(r.anio), r]));
  const tramos = [];
  let factor = 1;
  if (!(valor > 0) || !(t1 > t0)) return { factor, minimo: valor || 0, tramos, estimado: false };
  const y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear();
  for (let y = y0; y <= y1; y++) {
    const ini = Math.max(t0, Date.UTC(y, 0, 1)), fin = Math.min(t1, Date.UTC(y + 1, 0, 1));
    const diasAnio = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / DAY;
    const dias = (fin - ini) / DAY;
    if (dias <= 0) continue;
    const fila = porAnio.get(y);
    const tasa = fila ? Number(fila.variacion) : ipcFuturo;
    const estimado = !fila || !!fila.estimado;
    const f = Math.pow(1 + tasa / 100, dias / diasAnio);
    factor *= f;
    tramos.push({ anio: y, dias, diasAnio, tasa, estimado, factor: f, acumulado: factor });
  }
  return { factor, minimo: valor * factor, tramos, estimado: tramos.some(t => t.estimado) };
}
